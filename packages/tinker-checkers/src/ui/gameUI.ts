import Component from "licia/Component";
import type { Difficulty } from "../game/ai";
import type { GameState, Mode } from "../game/state";
import { GameInfo } from "./gameInfo";
import { MenuPanel } from "./menuPanel";
import { ResultPanel } from "./resultPanel";
import { TopBar } from "./topBar";

/**
 * The DOM side of the game: the top bar, the status column and the two
 * panels that sit over the board. What the player does leaves as an event.
 */
export class GameUI extends Component {
  private readonly topBar: TopBar;
  private readonly gameInfo: GameInfo;
  private readonly menuPanel: MenuPanel;
  private readonly resultPanel: ResultPanel;

  constructor(container: HTMLElement) {
    super(container);
    this.setHtml(`
      <header id="topbar" class="topbar"></header>
      <aside id="game-info" class="game-info"></aside>
      <section id="panel-menu" class="overlay hidden"></section>
      <section id="panel-result" class="overlay hidden"></section>
    `);
    const host = (id: string) => this.find(`#${id}`).get(0) as HTMLElement;
    this.topBar = new TopBar(host("topbar"), {
      onMenu: () => this.emit("menu"),
      onUndo: () => this.emit("undo"),
      onToggleSound: () => this.emit("sound"),
    });
    this.gameInfo = new GameInfo(host("game-info"));
    this.menuPanel = new MenuPanel(host("panel-menu"), {
      onStart: () => this.emit("start"),
      onMode: (mode: Mode) => this.emit("mode", mode),
      onDifficulty: (difficulty: Difficulty) =>
        this.emit("difficulty", difficulty),
    });
    this.resultPanel = new ResultPanel(host("panel-result"), {
      onAgain: () => this.emit("start"),
      onMenu: () => this.emit("menu"),
    });
  }

  showMenu() {
    this.resultPanel.hide();
    this.menuPanel.show();
  }

  hideMenu() {
    this.menuPanel.hide();
  }

  showResult(result: "dark" | "light" | "draw") {
    this.menuPanel.hide();
    this.resultPanel.showResult(result);
  }

  setTurn(state: GameState) {
    this.gameInfo.setTurn(state);
  }

  setUndoEnabled(enabled: boolean) {
    this.topBar.setUndoEnabled(enabled);
  }

  setSoundEnabled(enabled: boolean) {
    this.topBar.setSoundEnabled(enabled);
  }

  setMode(mode: Mode) {
    this.menuPanel.setMode(mode);
  }

  setDifficulty(difficulty: Difficulty) {
    this.menuPanel.setDifficulty(difficulty);
  }
}
