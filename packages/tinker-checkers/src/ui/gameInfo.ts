import Component from "licia/Component";
import { DARK, LIGHT, playerToSide } from "../game/rules";
import { humanSide, type GameState } from "../game/state";
import { t } from "tinker-share/lib/i18n";

/** The status column above the board: whose turn it is. */
export class GameInfo extends Component {
  private readonly pill: HTMLElement;
  private readonly stone: HTMLElement;
  private readonly label: HTMLElement;

  constructor(container: HTMLElement) {
    super(container);
    this.setHtml(`
      <div class="turn-pill">
        <span class="turn-stone black"></span>
        <span class="turn-label"></span>
      </div>
      <p class="hint">${t("hint")}</p>
      <p class="rules-note">${t("rulesNote")}</p>
    `);
    this.pill = this.find(".turn-pill").get(0) as HTMLElement;
    this.stone = this.find(".turn-stone").get(0) as HTMLElement;
    this.label = this.find(".turn-label").get(0) as HTMLElement;
  }

  /** Show who is to move, or that the computer is thinking. */
  setTurn(state: GameState) {
    const side = playerToSide(state.draughts.player);
    const thinking = state.phase === "thinking";
    let label = side === DARK ? t("blackTurn") : t("whiteTurn");
    if (state.mode === "pve") {
      label = thinking
        ? t("cpuThinking")
        : side === humanSide
          ? t("yourMove")
          : t("cpuThinking");
    }
    this.label.textContent = label;
    this.stone.className = `turn-stone ${side === LIGHT ? "white" : "black"}`;
    this.pill.classList.toggle("thinking", thinking);
  }

}
