import Component from "licia/Component";
import type { GameState } from "../game/state";
import { TurnPill } from "./turnPill";
import { t } from "tinker-share/lib/i18n";

export type TopBarActions = {
  onMenu: () => void;
  onToggleSound: () => void;
};

/** The bar above the board: menu, score, turn and the sound toggle. */
export class TopBar extends Component {
  private readonly turnPill: TurnPill;
  private readonly blackScore: HTMLElement;
  private readonly whiteScore: HTMLElement;
  private readonly soundButton: HTMLButtonElement;

  constructor(container: HTMLElement, actions: TopBarActions) {
    super(container);
    this.setHtml(`
      <button id="menuButton" class="ghost-button" type="button">
        ${t("menu")}
      </button>
      <div class="scoreboard" aria-label="Score">
        <div class="score black-score">
          <span class="score-stone black"></span>
          <strong id="blackScore">2</strong>
        </div>
        <div class="score-divider">:</div>
        <div class="score white-score">
          <strong id="whiteScore">2</strong>
          <span class="score-stone white"></span>
        </div>
      </div>
      <div id="turnPill" class="turn-pill"></div>
      <div class="top-actions">
        <button
          id="soundButton"
          class="ghost-button icon-button"
          type="button"
          aria-label="${t("sound")}"
          aria-pressed="true"
        >
          <svg class="sound-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9v6h4l5 4V5L8 9H4Z" />
            <path
              class="sound-waves"
              d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"
            />
            <path class="sound-off-line" d="m17 9 4 6m0-6-4 6" />
          </svg>
        </button>
      </div>
    `);
    this.turnPill = new TurnPill(this.find("#turnPill").get(0) as HTMLElement);
    this.blackScore = this.find("#blackScore").get(0) as HTMLElement;
    this.whiteScore = this.find("#whiteScore").get(0) as HTMLElement;
    this.soundButton = this.find("#soundButton").get(0) as HTMLButtonElement;
    this.setup({
      events: {
        "click #menuButton": actions.onMenu,
        "click #soundButton": actions.onToggleSound,
      },
    });
  }

  setTurn(state: GameState) {
    this.turnPill.setTurn(state);
  }

  setScore(black: number, white: number) {
    this.blackScore.textContent = String(black);
    this.whiteScore.textContent = String(white);
  }

  setSoundEnabled(enabled: boolean) {
    this.soundButton.setAttribute("aria-pressed", String(enabled));
    this.soundButton.setAttribute(
      "aria-label",
      enabled ? t("sound") : t("soundOff"),
    );
    this.soundButton.classList.toggle("muted", !enabled);
  }
}
