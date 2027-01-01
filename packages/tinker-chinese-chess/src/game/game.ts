import type { PhotoSurface } from "tinker-share/textures/types";
import type { WebGPURenderer } from "three/webgpu";
import clamp from "licia/clamp";
import contain from "licia/contain";
import filter from "licia/filter";
import last from "licia/last";
import map from "licia/map";
import min from "licia/min";
import { AudioKit } from "../lib/audio";
import { chooseEngineMove, initGodogpawEngine } from "../lib/godogpaw";
import { bindInput } from "../lib/input";
import {
  cellToWorld,
  createScene,
  updateSceneMotion,
  type ChessScene,
} from "./scene";
import {
  loadDifficulty,
  loadMode,
  saveDifficulty,
  saveMode,
} from "../lib/storage";
import type { GameUI } from "../ui/gameUI";
import {
  applyMove,
  BLACK,
  COLUMNS,
  generateLegalMoves,
  index,
  newBoard,
  RED,
  resultFor,
  ROWS,
  type Move,
} from "./rules";
import {
  computerSide,
  createGameState,
  type Difficulty,
  type GameState,
  type Mode,
} from "./state";

/** A finished match: the side that won, or a draw. */
export type MatchResult = "red" | "black" | "draw";

/**
 * The match itself: the board state, the computer opponent, and everything
 * the UI shows. The UI reports what the player does; the game reacts.
 */
export class Game {
  private readonly scene: ChessScene;
  private readonly ui: GameUI;
  private readonly audio: AudioKit;
  private readonly state: GameState;
  private readonly pollGamepad: (now: number) => void;
  private selectedMoves: Move[] = [];
  private matchVersion = 0;
  private lastMove: Move | null = null;
  private renderScheduled = false;
  private computerMoveTimer: number | undefined;

  constructor(
    renderer: WebGPURenderer,
    woodTextures: PhotoSurface,
    ui: GameUI,
  ) {
    this.ui = ui;
    this.audio = new AudioKit();
    this.state = createGameState(loadMode(), loadDifficulty());
    this.scene = createScene(renderer, woodTextures);
    initGodogpawEngine();

    this.ui.on("start", () => this.startMatch());
    this.ui.on("menu", () => this.openMenu());
    this.ui.on("undo", () => this.undo());
    this.ui.on("sound", () => this.toggleSound());
    this.ui.on("mode", (mode: Mode) => this.setMode(mode));
    this.ui.on("difficulty", (difficulty: Difficulty) =>
      this.setDifficulty(difficulty),
    );
    this.ui.on("move", (rowDelta: number, columnDelta: number) =>
      this.moveCursor(rowDelta, columnDelta),
    );
    this.ui.on("place", () => {
      this.selectCell(this.state.cursor.row, this.state.cursor.column);
    });

    const input = bindInput(this.scene, {
      getPhase: () => this.state.phase,
      getCursor: () => this.state.cursor,
      setCursor: (row, column) => this.setCursor(row, column),
      moveCursor: (rowDelta, columnDelta) =>
        this.moveCursor(rowDelta, columnDelta),
      selectCell: (row, column) => this.selectCell(row, column),
      startMatch: () => this.startMatch(),
      openMenu: () => this.openMenu(),
      undo: () => this.undo(),
      unlockAudio: () => this.audio.unlock(),
      requestRender: () => this.requestRender(),
    });
    this.pollGamepad = input.pollGamepad;

    window.addEventListener("resize", () => {
      this.scene.resize();
      this.requestRender();
    });

    this.ui.setMode(this.state.mode);
    this.ui.setDifficulty(this.state.difficulty);
    this.ui.showMenu();
  }

  start() {
    this.refreshBoard();
    this.refreshTurn();
    this.requestRender();
  }

  // ------------------------------------------------------------------ match

  private startMatch() {
    this.resetMatchState("play");
    this.setCursor(6, 4);
    this.ui.hideMenu();
    this.refreshBoard();
    this.refreshTurn();
    this.audio.unlock();
  }

  private openMenu() {
    this.resetMatchState("menu");
    this.ui.showMenu();
    this.refreshBoard();
    this.refreshTurn();
  }

  private resetMatchState(phase: "menu" | "play") {
    this.cancelComputerMove();
    this.matchVersion++;
    this.state.board = newBoard();
    this.state.history.length = 0;
    this.state.phase = phase;
    if (phase === "play") this.state.turn = RED;
    this.state.selected = null;
    this.state.legalTargets = [];
    this.selectedMoves = [];
    this.lastMove = null;
  }

  private setMode(mode: Mode) {
    this.state.mode = mode;
    saveMode(mode);
    this.ui.setMode(mode);
    this.refreshTurn();
  }

  private setDifficulty(difficulty: Difficulty) {
    this.state.difficulty = difficulty;
    saveDifficulty(difficulty);
    this.ui.setDifficulty(difficulty);
  }

  private toggleSound() {
    this.state.sound = !this.state.sound;
    this.audio.setEnabled(this.state.sound);
    this.audio.unlock();
    this.ui.setSoundEnabled(this.state.sound);
  }

  private undo() {
    if (
      this.state.phase === "menu" ||
      this.state.phase === "thinking" ||
      this.state.history.length === 0
    ) {
      return;
    }
    this.cancelComputerMove();
    const count =
      this.state.mode === "pve" ? min(2, this.state.history.length) : 1;
    for (let i = 0; i < count; i++) {
      const move = this.state.history.pop()!;
      this.state.board[move.from] = move.piece;
      this.state.board[move.to] = move.captured;
    }
    this.matchVersion++;
    this.state.turn =
      this.state.history.length % 2 === 0 ? RED : BLACK;
    this.state.phase = "play";
    this.state.selected = null;
    this.state.legalTargets = [];
    this.selectedMoves = [];
    this.lastMove = last(this.state.history) ?? null;
    this.scene.cursor.visible = true;
    this.refreshBoard();
    this.refreshTurn();
  }

  // ------------------------------------------------------------------- moves

  private commitMove(move: Move) {
    applyMove(this.state.board, move);
    this.state.history.push(move);
    this.state.selected = null;
    this.state.legalTargets = [];
    this.selectedMoves = [];
    this.lastMove = move;
    this.audio.unlock();
    this.audio.play(move.captured !== 0);
    this.state.turn = this.state.turn === RED ? BLACK : RED;
    this.refreshBoard(true);

    const result = resultFor(this.state.board, this.state.turn);
    if (result !== "playing") {
      this.finish(result);
      return;
    }
    if (this.state.mode === "pve" && this.state.turn === computerSide) {
      this.state.phase = "thinking";
      const currentMatch = this.matchVersion;
      this.computerMoveTimer = window.setTimeout(() => {
        this.computerMoveTimer = undefined;
        if (currentMatch === this.matchVersion) void this.runComputerMove();
      }, 420);
    }
    this.refreshTurn();
  }

  private selectCell(row: number, column: number) {
    if (this.state.phase !== "play") return;
    const cell = index(row, column);
    if (
      this.state.selected !== null &&
      contain(this.state.legalTargets, cell)
    ) {
      const move = this.selectedMoves.find(
        (candidate) =>
          candidate.from === this.state.selected && candidate.to === cell,
      );
      if (move) this.commitMove(move);
      return;
    }
    if (
      this.state.board[cell] !== 0 &&
      Math.sign(this.state.board[cell]) === this.state.turn
    ) {
      this.state.selected = cell;
      this.selectedMoves = filter(
        generateLegalMoves(this.state.board, this.state.turn),
        (move) => move.from === cell,
      );
      this.state.legalTargets = map(this.selectedMoves, (move) => move.to);
    } else {
      this.state.selected = null;
      this.state.legalTargets = [];
      this.selectedMoves = [];
    }
    this.scene.updateSelection(this.state.selected, this.state.legalTargets);
    this.requestRender();
    this.refreshTurn();
  }

  private moveCursor(rowDelta: number, columnDelta: number) {
    this.setCursor(
      this.state.cursor.row + rowDelta,
      this.state.cursor.column + columnDelta,
    );
  }

  private setCursor(row: number, column: number) {
    this.state.cursor.row = clamp(row, 0, ROWS - 1);
    this.state.cursor.column = clamp(column, 0, COLUMNS - 1);
    const point = cellToWorld(this.state.cursor.row, this.state.cursor.column);
    this.scene.cursor.position.set(
      point.x,
      this.scene.cursor.position.y,
      point.z,
    );
    this.requestRender();
  }

  // ---------------------------------------------------------------- computer

  private async runComputerMove() {
    if (this.state.phase !== "thinking") return;
    const currentMatch = this.matchVersion;
    try {
      const move = await chooseEngineMove(
        this.state.board,
        this.state.history,
        this.state.difficulty,
      );
      if (currentMatch !== this.matchVersion || this.state.phase !== "thinking") {
        return;
      }
      if (!move) {
        this.finish(
          resultFor(this.state.board, computerSide) as MatchResult,
        );
        return;
      }
      this.setCursor(Math.floor(move.to / COLUMNS), move.to % COLUMNS);
      this.state.phase = "play";
      this.commitMove(move);
    } catch (error) {
      console.error("godogpaw search failed:", error);
      if (currentMatch !== this.matchVersion || this.state.phase !== "thinking") {
        return;
      }
      this.state.phase = "play";
      this.refreshTurn();
    }
  }

  private finish(result: MatchResult) {
    this.state.phase = "over";
    this.scene.cursor.visible = false;
    this.ui.showResult(result);
    this.refreshTurn();
  }

  private cancelComputerMove() {
    if (this.computerMoveTimer !== undefined) {
      window.clearTimeout(this.computerMoveTimer);
      this.computerMoveTimer = undefined;
    }
  }

  // ----------------------------------------------------------------- render

  private refreshTurn() {
    this.ui.setTurn(this.state);
    this.ui.setUndoEnabled(
      this.state.history.length > 0 && this.state.phase !== "thinking",
    );
  }

  private refreshBoard(animate = false) {
    this.scene.syncBoard(
      this.state.board,
      this.state.selected,
      this.state.legalTargets,
      animate,
    );
    if (this.lastMove) {
      const point = cellToWorld(
        Math.floor(this.lastMove.to / COLUMNS),
        this.lastMove.to % COLUMNS,
      );
      this.scene.lastMark.position.set(
        point.x,
        this.scene.lastMark.position.y,
        point.z,
      );
      this.scene.lastMark.visible = true;
    } else {
      this.scene.lastMark.visible = false;
    }
    this.requestRender();
  }

  private requestRender() {
    if (this.renderScheduled) return;
    this.renderScheduled = true;
    requestAnimationFrame(this.renderFrame);
  }

  private renderFrame = (now: number) => {
    this.renderScheduled = false;
    this.pollGamepad(now);
    const visible =
      this.state.phase === "play" || this.state.phase === "thinking";
    this.scene.cursor.visible = visible;
    const hasMotion = updateSceneMotion(this.scene, now);
    this.scene.renderer.render(this.scene.scene, this.scene.camera);
    if (visible || hasMotion) this.requestRender();
  };
}
