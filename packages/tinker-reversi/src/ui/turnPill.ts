import Component from "licia/Component";
import { BLACK } from "../game/rules";
import type { GameState } from "../game/state";
import { t } from "tinker-share/lib/i18n";

/** The pill in the top bar: whose turn it is. */
export class TurnPill extends Component {
  private readonly stone: HTMLElement;
  private readonly label: HTMLElement;

  constructor(container: HTMLElement) {
    super(container);
    this.setHtml(`
      <span class="turn-stone black"></span>
      <span class="turn-label"></span>
    `);
    this.stone = this.find(".turn-stone").get(0) as HTMLElement;
    this.label = this.find(".turn-label").get(0) as HTMLElement;
  }

  /** Show who is to move, that the pieces are settling, or that a pass is due. */
  setTurn(state: GameState) {
    const thinking = state.phase === "thinking";
    let label = state.turn === BLACK ? t("black") : t("white");
    if (state.phase === "animating") {
      label = t("pieceSettling");
    } else if (state.mode === "pve") {
      label = thinking
        ? t("cpuThinking")
        : state.turn === BLACK
          ? t("yourMove")
          : t("cpuThinking");
    }
    if (state.passed && state.phase === "play") label = t("pass");
    this.label.textContent = label;
    this.stone.className = `turn-stone ${state.turn === BLACK ? "black" : "white"}`;
    this.container.classList.toggle("thinking", thinking);
  }
}
