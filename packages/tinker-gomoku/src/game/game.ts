import type { PhotoSurface } from "tinker-share/textures/types";
import type { WebGPURenderer } from "three/webgpu";
import clamp from "licia/clamp";
import { AudioKit } from "../lib/audio";
import { bindInput } from "../lib/input";
import {
  cellToWorld,
  createScene,
  updateSceneMotion,
  type GomokuScene,
} from "./scene";
import {
  loadDifficulty,
  loadMode,
  saveDifficulty,
  saveMode,
} from "../lib/storage";
import type { GameUI } from "../ui/gameUI";
import { chooseMove } from "./ai/index";
import {
  BLACK,
  BOARD_SIZE,
  EMPTY,
  index,
  isFull,
  newBoard,
  opposite,
  WHITE,
  winningLine,
  type Stone,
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
  private readonly scene: GomokuScene;
  private readonly ui: GameUI;
  private readonly audio: AudioKit;
  private readonly state: GameState;
  private readonly pollGamepad: () => void;
  private computerMoveTimer: number | undefined;
  private resultTimer: number | undefined;
  private matchVersion = 0;

  constructor(
    renderer: WebGPURenderer,
    woodTextures: PhotoSurface,
    ui: GameUI,
  ) {
    this.ui = ui;
    this.audio = new AudioKit();
    this.state = createGameState(loadMode(), loadDifficulty());
    this.scene = createScene(renderer, woodTextures);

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
    });
    this.pollGamepad = input.pollGamepad;

    window.addEventListener("resize", this.scene.resize);

    this.ui.setMode(this.state.mode);
    this.ui.setDifficulty(this.state.difficulty);
    this.ui.showMenu();
    this.scene.cursor.visible = false;
  }

  start() {
    this.ui.setTurn(this.state);
    void this.scene.renderer.setAnimationLoop(this.renderFrame);
  }

  // ------------------------------------------------------------------ match

  private startMatch() {
    this.cancelPendingTimers();
    this.matchVersion++;
    this.state.board = newBoard();
    this.state.history = [];
    this.state.turn = BLACK;
    this.state.phase = "play";
    this.setCursor(7, 7);
    this.scene.clearStones();
    this.ui.hideMenu();
    this.updateTurn();
    this.audio.unlock();
  }

  private openMenu() {
    this.cancelPendingTimers();
    this.matchVersion++;
    this.state.phase = "menu";
    this.state.board = newBoard();
    this.state.history = [];
    this.scene.clearStones();
    this.ui.showMenu();
    this.updateTurn();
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
    if (this.state.board[index(row, column)] !== EMPTY) return;
    const stone = this.state.turn;
    this.state.board[index(row, column)] = stone;
    this.state.history.push({ row, column, stone });
    this.scene.addStone(stone, row, column, true);
    const point = cellToWorld(row, column);
    this.scene.lastMark.position.set(
      point.x,
      this.scene.cursor.position.y + 0.04,
      point.z,
    );
    this.scene.lastMark.visible = true;
    this.audio.unlock();
    this.audio.play();

    const line = winningLine(this.state.board, row, column);
    if (line) {
      this.scene.updateWinLine(line);
      this.state.phase = "over";
      const currentMatch = this.matchVersion;
      this.resultTimer = window.setTimeout(() => {
        this.resultTimer = undefined;
        if (this.state.phase === "over" && this.matchVersion === currentMatch) {
          this.showResult(stone);
        }
      }, 2000);
      return;
    }
    if (isFull(this.state.board)) {
      this.showResult(0);
      return;
    }

    this.state.turn = opposite(stone);
    if (this.state.mode === "pve" && this.state.turn !== BLACK) {
      this.state.phase = "thinking";
      const currentMatch = this.matchVersion;
      this.computerMoveTimer = window.setTimeout(() => {
        this.computerMoveTimer = undefined;
        if (this.matchVersion === currentMatch) this.runComputerMove();
      }, 380);
    }
    this.updateTurn();
  }

  private moveCursor(rowDelta: number, columnDelta: number) {
    if (this.state.phase !== "play" && this.state.phase !== "thinking") return;
    this.setCursor(this.state.cursor.row + rowDelta, this.state.cursor.column + columnDelta);
  }

  private setCursor(row: number, column: number) {
    this.state.cursor.row = clamp(row, 0, BOARD_SIZE - 1);
    this.state.cursor.column = clamp(column, 0, BOARD_SIZE - 1);
    const point = cellToWorld(this.state.cursor.row, this.state.cursor.column);
    this.scene.cursor.position.x = point.x;
    this.scene.cursor.position.z = point.z;
  }

  // ---------------------------------------------------------------- computer

  private runComputerMove() {
    if (this.state.phase !== "thinking") return;
    const move = chooseMove(this.state.history, WHITE, this.state.difficulty);
    if (!move) {
      this.showResult(0);
      return;
    }
    this.setCursor(move.row, move.column);
    this.state.phase = "play";
    this.placeStone(move.row, move.column);
  }

  private showResult(winner: Stone | 0) {
    this.state.phase = "over";
    this.scene.cursor.visible = false;
    this.ui.showResult(
      winner === 0 ? "draw" : winner === BLACK ? "black" : "white",
    );
    this.updateTurn();
  }

  private cancelPendingTimers() {
    if (this.computerMoveTimer !== undefined) {
      window.clearTimeout(this.computerMoveTimer);
      this.computerMoveTimer = undefined;
    }
    if (this.resultTimer !== undefined) {
      window.clearTimeout(this.resultTimer);
      this.resultTimer = undefined;
    }
  }

  // ----------------------------------------------------------------- render

  private updateTurn() {
    this.ui.setTurn(this.state);
  }

  private renderFrame = (now: number) => {
    this.pollGamepad();
    const visible =
      this.state.phase === "play" || this.state.phase === "thinking";
    this.scene.cursor.visible = visible;
    updateSceneMotion(this.scene, now);
    this.scene.renderer.render(this.scene.scene, this.scene.camera);
  };
}
