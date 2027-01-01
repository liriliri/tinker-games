import type { WebGPURenderer } from "three/webgpu";
import clamp from "licia/clamp";
import max from "licia/max";
import { AudioKit } from "../lib/audio";
import { bindInput } from "../lib/input";
import {
  cellToWorld,
  createScene,
  updateSceneMotion,
  type ReversiScene,
} from "./scene";
import {
  loadDifficulty,
  loadMode,
  saveDifficulty,
  saveMode,
} from "../lib/storage";
import type { GameUI } from "../ui/gameUI";
import { chooseMove } from "./ai";
import {
  BLACK,
  BOARD_SIZE,
  countStones,
  getFlips,
  getLegalMoves,
  index,
  newBoard,
  opposite,
} from "./rules";
import {
  createGameState,
  type Difficulty,
  type GameState,
  type Mode,
} from "./state";

/** A finished match: the side that won, or a draw. */
export type MatchResult = "black" | "white" | "draw";

/**
 * The match itself: the board state, the computer opponent, and everything
 * the UI shows. The UI reports what the player does; the game reacts.
 */
export class Game {
  private readonly scene: ReversiScene;
  private readonly ui: GameUI;
  private readonly audio: AudioKit;
  private readonly state: GameState;
  private readonly pollGamepad: () => void;
  private computerMoveTimer: number | undefined;
  private passTimer: number | undefined;
  private animationTimer: number | undefined;
  private matchVersion = 0;
  private renderScheduled = false;

  constructor(renderer: WebGPURenderer, ui: GameUI) {
    this.ui = ui;
    this.audio = new AudioKit();
    this.state = createGameState(loadMode(), loadDifficulty());
    this.scene = createScene(renderer);

    this.ui.on("start", () => this.startMatch());
    this.ui.on("menu", () => this.openMenu());
    this.ui.on("sound", () => this.toggleSound());
    this.ui.on("mode", (mode: Mode) => this.setMode(mode));
    this.ui.on("difficulty", (difficulty: Difficulty) =>
      this.setDifficulty(difficulty),
    );
    this.ui.on("move", (rowDelta: number, columnDelta: number) =>
      this.moveCursor(rowDelta, columnDelta),
    );
    this.ui.on("place", () => {
      this.placeStone(this.state.cursor.row, this.state.cursor.column);
    });

    const input = bindInput(this.scene, {
      getPhase: () => this.state.phase,
      getCursor: () => this.state.cursor,
      setCursor: (row, column) => this.setCursor(row, column),
      moveCursor: (rowDelta, columnDelta) =>
        this.moveCursor(rowDelta, columnDelta),
      placeStone: (row, column) => this.placeStone(row, column),
      startMatch: () => this.startMatch(),
      openMenu: () => this.openMenu(),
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
    this.updateScore();
    this.updateTurn();
    this.scene.cursor.visible = false;
  }

  start() {
    this.requestRender();
  }

  // ------------------------------------------------------------------ match

  private startMatch() {
    this.resetMatchState("play");
    this.setCursor(2, 3);
    this.scene.syncBoard(this.state.board);
    this.scene.cursor.visible = true;
    this.requestRender();
    this.ui.hideMenu();
    this.updateScore();
    this.beginTurn();
    this.audio.unlock();
  }

  private openMenu() {
    this.resetMatchState("menu");
    this.scene.clearStones();
    this.scene.updateLegalMoves([]);
    this.scene.cursor.visible = false;
    this.requestRender();
    this.ui.showMenu();
    this.updateScore();
    this.updateTurn();
  }

  private resetMatchState(phase: "menu" | "play") {
    this.cancelPendingTimers();
    this.matchVersion++;
    this.state.board = newBoard();
    this.state.turn = BLACK;
    this.state.passed = false;
    this.state.phase = phase;
  }

  private setMode(mode: Mode) {
    this.state.mode = mode;
    saveMode(mode);
    this.ui.setMode(mode);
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

  // ------------------------------------------------------------------- moves

  private placeStone(row: number, column: number) {
    if (this.state.phase !== "play") return;
    const flips = getFlips(this.state.board, row, column, this.state.turn);
    if (flips.length === 0) return;

    const stone = this.state.turn;
    const cell = index(row, column);
    this.state.board[cell] = stone;
    for (const flip of flips) this.state.board[flip] = stone;
    this.scene.syncBoard(this.state.board, cell, flips);
    this.requestRender();
    this.updateScore();
    this.audio.unlock();
    this.audio.play();
    this.state.phase = "animating";
    this.state.passed = false;
    this.state.turn = stone;
    this.updateTurn();
    const currentMatch = this.matchVersion;
    const animationDuration = 620 + max(0, flips.length - 1) * 40;
    this.animationTimer = window.setTimeout(() => {
      this.animationTimer = undefined;
      if (this.state.phase !== "animating" || this.matchVersion !== currentMatch) {
        return;
      }
      this.state.turn = opposite(stone);
      this.state.phase = "play";
      this.beginTurn();
    }, animationDuration);
  }

  private moveCursor(rowDelta: number, columnDelta: number) {
    if (this.state.phase !== "play") return;
    this.setCursor(
      this.state.cursor.row + rowDelta,
      this.state.cursor.column + columnDelta,
    );
  }

  private setCursor(row: number, column: number) {
    this.state.cursor.row = clamp(row, 0, BOARD_SIZE - 1);
    this.state.cursor.column = clamp(column, 0, BOARD_SIZE - 1);
    const point = cellToWorld(this.state.cursor.row, this.state.cursor.column);
    this.scene.cursor.position.x = point.x;
    this.scene.cursor.position.z = point.z;
    this.requestRender();
  }

  // ---------------------------------------------------------------- computer

  /** Start a turn, passing the move on when the side to play has none. */
  private beginTurn() {
    const moves = getLegalMoves(this.state.board, this.state.turn);
    if (moves.length === 0) {
      if (getLegalMoves(this.state.board, opposite(this.state.turn)).length === 0) {
        this.showResult();
        return;
      }
      const currentMatch = this.matchVersion;
      const passedStone = this.state.turn;
      this.state.passed = true;
      this.updateTurn();
      this.scene.updateLegalMoves([]);
      this.requestRender();
      this.passTimer = window.setTimeout(() => {
        this.passTimer = undefined;
        if (this.state.phase !== "play" || this.matchVersion !== currentMatch) {
          return;
        }
        this.state.turn = opposite(passedStone);
        this.state.passed = false;
        this.updateTurn();
        this.beginTurn();
      }, 680);
      return;
    }

    this.state.passed = false;
    this.refreshLegalMoves(moves);
    this.updateTurn();
    if (this.state.mode === "pve" && this.state.turn !== BLACK) {
      this.state.phase = "thinking";
      this.scene.updateLegalMoves([]);
      this.requestRender();
      this.updateTurn();
      const currentMatch = this.matchVersion;
      this.computerMoveTimer = window.setTimeout(() => {
        this.computerMoveTimer = undefined;
        if (this.matchVersion === currentMatch) this.runComputerMove();
      }, 430);
    }
  }

  private runComputerMove() {
    if (this.state.phase !== "thinking") return;
    const move = chooseMove(this.state.board, this.state.turn, this.state.difficulty);
    if (!move) {
      this.state.phase = "play";
      this.beginTurn();
      return;
    }
    this.setCursor(move.row, move.column);
    this.state.phase = "play";
    this.placeStone(move.row, move.column);
  }

  private showResult() {
    this.cancelPendingTimers();
    const score = countStones(this.state.board);
    this.state.phase = "over";
    this.state.passed = false;
    this.scene.cursor.visible = false;
    this.scene.updateLegalMoves([]);
    this.requestRender();
    this.ui.showResult(
      score.black === score.white
        ? "draw"
        : score.black > score.white
          ? "black"
          : "white",
      score.black,
      score.white,
    );
    this.updateTurn();
  }

  private cancelPendingTimers() {
    if (this.computerMoveTimer !== undefined) {
      window.clearTimeout(this.computerMoveTimer);
      this.computerMoveTimer = undefined;
    }
    if (this.passTimer !== undefined) {
      window.clearTimeout(this.passTimer);
      this.passTimer = undefined;
    }
    if (this.animationTimer !== undefined) {
      window.clearTimeout(this.animationTimer);
      this.animationTimer = undefined;
    }
  }

  // ----------------------------------------------------------------- render

  private refreshLegalMoves(moves: ReturnType<typeof getLegalMoves>) {
    this.scene.updateLegalMoves(this.state.phase === "play" ? moves : []);
    this.requestRender();
  }

  private updateScore() {
    const score = countStones(this.state.board);
    this.ui.setScore(score.black, score.white);
  }

  private updateTurn() {
    this.ui.setTurn(this.state);
  }

  private requestRender() {
    if (this.renderScheduled) return;
    this.renderScheduled = true;
    requestAnimationFrame(this.renderFrame);
  }

  private renderFrame = (now: number) => {
    this.renderScheduled = false;
    this.pollGamepad();
    const visible =
      this.state.phase === "play" || this.state.phase === "thinking";
    this.scene.cursor.visible = visible;
    const hasMotion = updateSceneMotion(this.scene, now);
    this.scene.renderer.render(this.scene.scene, this.scene.camera);
    if (visible || hasMotion) this.requestRender();
  };
}
