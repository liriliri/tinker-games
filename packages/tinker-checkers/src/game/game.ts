import type { WebGPURenderer } from "three/webgpu";
import clamp from "licia/clamp";
import contain from "licia/contain";
import filter from "licia/filter";
import last from "licia/last";
import map from "licia/map";
import min from "licia/min";
import sleep from "licia/sleep";
import sortBy from "licia/sortBy";
import { AudioKit } from "../lib/audio";
import { bindInput } from "../lib/input";
import {
  cellToWorld,
  createScene,
  updateSceneMotion,
  type CheckersScene,
} from "./scene";
import {
  loadDifficulty,
  loadMode,
  saveDifficulty,
  saveMode,
} from "../lib/storage";
import type { GameUI } from "../ui/gameUI";
import { chooseMove, type Difficulty } from "./ai";
import {
  CELL_COUNT,
  COLUMNS,
  DEFAULT_CURSOR_CELL,
  ROWS,
  boardFromGame,
  cellToDarkPos,
  darkPosToCell,
  index,
  movesFrom,
  newGame,
  playerToSide,
  restoreGame,
  resultFor,
  snapshotOf,
  type Move,
} from "./rules";
import {
  computerSide,
  createGameState,
  type GameState,
  type Mode,
} from "./state";

/** A finished match: the side that won, or a draw. */
export type MatchResult = "dark" | "light" | "draw";

/**
 * The match itself: the board state, the computer opponent, and everything
 * the UI shows. The UI reports what the player does; the game reacts.
 */
export class Game {
  private readonly scene: CheckersScene;
  private readonly ui: GameUI;
  private readonly audio: AudioKit;
  private readonly state: GameState;
  private matchVersion = 0;
  private lastMove: Move | null = null;
  private renderScheduled = false;

  constructor(renderer: WebGPURenderer, ui: GameUI) {
    this.ui = ui;
    this.audio = new AudioKit();
    this.state = createGameState(loadMode(), loadDifficulty());
    this.scene = createScene(renderer);

    this.scene.onPieceMotionComplete(() => this.audio.play());
    this.ui.on("start", () => this.startMatch());
    this.ui.on("menu", () => this.openMenu());
    this.ui.on("undo", () => this.undo());
    this.ui.on("sound", () => this.toggleSound());
    this.ui.on("mode", (mode: Mode) => this.setMode(mode));
    this.ui.on("difficulty", (difficulty: Difficulty) =>
      this.setDifficulty(difficulty),
    );

    bindInput(this.scene, {
      getPhase: () =>
        this.scene.isPieceMoving() ? "thinking" : this.state.phase,
      getCursor: () => this.state.cursor,
      moveCursor: (rowDelta, columnDelta) =>
        this.moveCursor(rowDelta, columnDelta),
      selectCell: (cell) => this.selectCell(cell),
      startMatch: () => this.startMatch(),
      openMenu: () => this.openMenu(),
      undo: () => this.undo(),
      unlockAudio: () => this.audio.unlock(),
      requestRender: () => this.requestRender(),
    });

    window.addEventListener("resize", () => {
      this.scene.resize();
      this.requestRender();
    });

    this.ui.setMode(this.state.mode);
    this.ui.setDifficulty(this.state.difficulty);
    this.ui.showMenu();
  }

  start() {
    this.refresh();
  }

  // ------------------------------------------------------------------ match

  private startMatch() {
    this.resetMatchState("play");
    this.ui.hideMenu();
    this.audio.unlock();
    this.refresh();
  }

  private openMenu() {
    this.resetMatchState("menu");
    this.ui.showMenu();
    this.refresh();
  }

  private resetMatchState(phase: "menu" | "play") {
    this.matchVersion++;
    this.state.draughts = newGame();
    this.state.history.length = 0;
    this.state.moves.length = 0;
    this.state.phase = phase;
    this.state.cursor = DEFAULT_CURSOR_CELL;
    this.clearSelection();
    this.lastMove = null;
  }

  private setMode(mode: Mode) {
    this.state.mode = mode;
    saveMode(mode);
    this.ui.setMode(mode);
    this.refresh();
  }

  private setDifficulty(difficulty: Difficulty) {
    this.state.difficulty = difficulty;
    saveDifficulty(difficulty);
    this.ui.setDifficulty(difficulty);
  }

  private toggleSound() {
    this.state.sound = !this.state.sound;
    this.audio.setEnabled(this.state.sound);
    this.ui.setSoundEnabled(this.state.sound);
  }

  private undo() {
    if (
      this.state.phase === "menu" ||
      this.state.phase === "thinking" ||
      this.scene.isPieceMoving() ||
      this.state.history.length === 0
    ) {
      return;
    }
    const count = this.state.mode === "pve" ? min(2, this.state.history.length) : 1;
    let snapshot = last(this.state.history)!;
    for (let step = 0; step < count; step++) {
      snapshot = this.state.history.pop()!;
      this.state.moves.pop();
    }
    this.state.draughts = restoreGame(snapshot);
    this.matchVersion++;
    this.state.phase = "play";
    this.clearSelection();
    this.lastMove = last(this.state.moves) ?? null;
    this.state.cursor = this.lastMove
      ? darkPosToCell(this.lastMove.destination)
      : DEFAULT_CURSOR_CELL;
    this.refresh();
  }

  // ------------------------------------------------------------------- moves

  private commitMove(move: Move) {
    this.state.history.push(snapshotOf(this.state.draughts));
    this.state.moves.push(move);
    this.state.draughts.move(move);
    this.clearSelection();
    this.lastMove = move;
    this.audio.unlock();
    this.refresh();

    const result = resultFor(this.state.draughts);
    if (result !== "playing") {
      this.state.phase = "over";
      this.refresh();
      void this.scheduleResult(result);
      return;
    }
    if (
      this.state.mode === "pve" &&
      playerToSide(this.state.draughts.player) === computerSide
    ) {
      void this.scheduleComputerMove();
    }
  }

  private selectCell(cell: number) {
    if (this.state.phase !== "play" || this.scene.isPieceMoving()) return;
    this.state.cursor = clamp(cell, 0, CELL_COUNT - 1);
    const targets = this.legalTargets();
    if (this.state.selected !== null && contain(targets, cell)) {
      const selectedPos = cellToDarkPos(this.state.selected);
      const targetPos = cellToDarkPos(cell);
      const candidates = sortBy(
        filter(
          this.state.selectedMoves,
          (move) =>
            move.origin === selectedPos && move.destination === targetPos,
        ),
        (move) => -move.captures.length,
      );
      if (candidates[0]) this.commitMove(candidates[0]);
      return;
    }
    const darkPos = cellToDarkPos(cell);
    const board = boardFromGame(this.state.draughts);
    const piece = board[cell];
    if (
      darkPos !== null &&
      piece !== 0 &&
      Math.sign(piece) === playerToSide(this.state.draughts.player)
    ) {
      this.state.selected = cell;
      this.state.selectedMoves = movesFrom(this.state.draughts, darkPos);
    } else {
      this.clearSelection();
    }
    this.refresh();
  }

  private moveCursor(rowDelta: number, columnDelta: number) {
    const row = Math.floor(this.state.cursor / COLUMNS);
    const column = this.state.cursor % COLUMNS;
    const nextRow = clamp(row + rowDelta, 0, ROWS - 1);
    const nextColumn = clamp(column + columnDelta, 0, COLUMNS - 1);
    this.setCursor(index(nextRow, nextColumn));
  }

  private setCursor(cell: number) {
    this.state.cursor = clamp(cell, 0, CELL_COUNT - 1);
    this.refresh();
  }

  private legalTargets() {
    return map(this.state.selectedMoves, (move) => darkPosToCell(move.destination));
  }

  private clearSelection() {
    this.state.selected = null;
    this.state.selectedMoves = [];
  }

  // ---------------------------------------------------------------- computer

  private async scheduleComputerMove() {
    this.state.phase = "thinking";
    const currentMatch = this.matchVersion;
    this.refresh();
    await this.waitForPieceIdle();
    if (currentMatch !== this.matchVersion) return;
    await sleep(220);
    if (currentMatch !== this.matchVersion) return;
    void this.runComputerMove(currentMatch);
  }

  private async runComputerMove(currentMatch: number) {
    if (this.state.phase !== "thinking" || this.scene.isPieceMoving()) return;
    if (currentMatch !== this.matchVersion) return;
    const move = await chooseMove(this.state.draughts, this.state.difficulty);
    if (currentMatch !== this.matchVersion) return;
    if (!move) {
      this.finish(resultFor(this.state.draughts) as MatchResult);
      return;
    }
    this.state.phase = "play";
    this.setCursor(darkPosToCell(move.destination));
    this.commitMove(move);
  }

  private async scheduleResult(result: MatchResult) {
    const currentMatch = this.matchVersion;
    await this.waitForPieceIdle();
    if (currentMatch !== this.matchVersion) return;
    await sleep(1600);
    if (currentMatch === this.matchVersion) this.finish(result);
  }

  private finish(result: MatchResult) {
    this.state.phase = "over";
    this.clearSelection();
    this.ui.showResult(result);
    this.refresh();
  }

  private waitForPieceIdle(): Promise<void> {
    if (!this.scene.isPieceMoving()) return Promise.resolve();
    return new Promise((resolve) => {
      const unsubscribe = this.scene.onPieceMotionComplete(() => {
        unsubscribe();
        resolve();
      });
    });
  }

  // ----------------------------------------------------------------- render

  private refresh() {
    const selectedCell = this.state.selected;
    const lastMoveCell = this.lastMove
      ? darkPosToCell(this.lastMove.destination)
      : null;
    this.scene.syncBoard(boardFromGame(this.state.draughts), this.lastMove);
    this.scene.updateSelection(this.state.selected, this.legalTargets());
    this.scene.updateLastMove(
      lastMoveCell !== selectedCell && lastMoveCell !== this.state.cursor
        ? lastMoveCell
        : null,
    );
    this.scene.cursor.visible =
      (this.state.phase === "play" || this.state.phase === "thinking") &&
      this.state.cursor !== selectedCell;
    const point = cellToWorld(
      Math.floor(this.state.cursor / COLUMNS),
      this.state.cursor % COLUMNS,
    );
    this.scene.cursor.position.x = point.x;
    this.scene.cursor.position.z = point.z;
    this.ui.setTurn(this.state);
    this.ui.setUndoEnabled(
      this.state.history.length > 0 && this.state.phase !== "thinking",
    );
    this.requestRender();
  }

  private requestRender() {
    if (this.renderScheduled) return;
    this.renderScheduled = true;
    requestAnimationFrame(this.renderFrame);
  }

  private renderFrame = (now: number) => {
    this.renderScheduled = false;
    const hasSceneMotion = updateSceneMotion(this.scene, now);
    const hasPieceMotion = this.scene.updatePieceMotion(now);
    const hasMotion = hasSceneMotion || hasPieceMotion;
    this.scene.renderer.render(this.scene.scene, this.scene.camera);
    if (hasMotion) this.requestRender();
  };
}
