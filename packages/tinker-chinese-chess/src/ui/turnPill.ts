import Component from "licia/Component";
import { isInCheck, RED } from "../game/rules";
import type { GameState } from "../game/state";
import { t } from "tinker-share/lib/i18n";

/** The pill in the top bar: whose turn it is. */
export class TurnPill extends Component {
  private readonly stone: HTMLElement;
  private readonly label: HTMLElement;

  constructor(container: HTMLElement) {
    super(container);
    this.setHtml(`
      <span class="turn-stone red"></span>
      <span class="turn-label"></span>
    `);
    this.stone = this.find(".turn-stone").get(0) as HTMLElement;
    this.label = this.find(".turn-label").get(0) as HTMLElement;
  }

  /** Show who is to move, whether the king is in check, or that the computer thinks. */
  setTurn(state: GameState) {
    const thinking = state.phase === "thinking";
    const inCheck =
      (state.phase === "play" || thinking) &&
      isInCheck(state.board, state.turn);
    let label = state.turn === RED ? t("redTurn") : t("blackTurn");
    if (state.mode === "pve") {
      label = thinking
        ? t("cpuThinking")
        : state.turn === RED
          ? t("yourMove")
          : t("cpuThinking");
    }
    if (inCheck && !thinking) label = t("check");
    this.label.textContent = label;
    this.stone.className = `turn-stone ${state.turn === RED ? "red" : "black"}`;
    this.container.classList.toggle("thinking", thinking);
    this.container.classList.toggle("check", inCheck);
  }
}
