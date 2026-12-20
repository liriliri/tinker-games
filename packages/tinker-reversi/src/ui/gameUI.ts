import Component from "licia/Component";
import type { Difficulty, GameState, Mode } from "../game/state";
import { MenuPanel } from "./menuPanel";
import { MobileControls } from "./mobileControls";
import { ResultPanel } from "./resultPanel";
import { TopBar } from "./topBar";

/**
 * The DOM side of the game: the top bar, the two panels over the board and
 * the touch pad. What the player does leaves as an event.
 */
export class GameUI extends Component {
  private readonly topBar: TopBar;
  private readonly menuPanel: MenuPanel;
  private readonly resultPanel: ResultPanel;

  constructor(container: HTMLElement) {
    super(container);
    this.setHtml(`
      <header id="topbar" class="topbar"></header>
      <section id="panel-menu" class="overlay hidden"></section>
      <section id="panel-result" class="overlay hidden"></section>
      <div id="mobile-controls" class="mobile-controls" aria-label="Board controls">
        
      </div>
    `);
    const host = (id: string) => this.find(`#${id}`).get(0) as HTMLElement;
    this.topBar = new TopBar(host("topbar"), {
      onMenu: () => this.emit("menu"),
      onToggleSound: () => this.emit("sound"),
    });
    this.menuPanel = new MenuPanel(host("panel-menu"), {
      onStart: () => this.emit("start"),
      onMode: (mode: Mode) => this.emit("mode", mode),
      onDifficulty: (difficulty: Difficulty) => this.emit("difficulty", difficulty),
    });
    this.resultPanel = new ResultPanel(host("panel-result"), {
      onAgain: () => this.emit("start"),
      onMenu: () => this.emit("menu"),
    });
    new MobileControls(host("mobile-controls"), {
      onMove: (rowDelta, columnDelta) =>
        this.emit("move", rowDelta, columnDelta),
      onPlace: () => this.emit("place"),
    });
  }

  showMenu() {
    this.resultPanel.hide();
    this.menuPanel.show();
  }

  hideMenu() {
    this.menuPanel.hide();
  }

  showResult(result: "black" | "white" | "draw", black: number, white: number) {
    this.menuPanel.hide();
    this.resultPanel.showResult(result, black, white);
  }

  setTurn(state: GameState) {
    this.topBar.setTurn(state);
  }

  setScore(black: number, white: number) {
    this.topBar.setScore(black, white);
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
