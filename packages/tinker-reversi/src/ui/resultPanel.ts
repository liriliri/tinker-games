import Component from "licia/Component";
import { t } from "tinker-share/lib/i18n";

export type ResultPanelActions = {
  onAgain: () => void;
  onMenu: () => void;
};

/** The end-of-match panel: who won, by how much, and what to do next. */
export class ResultPanel extends Component {
  private readonly title: HTMLElement;
  private readonly blackCount: HTMLElement;
  private readonly whiteCount: HTMLElement;

  constructor(container: HTMLElement, actions: ResultPanelActions) {
    super(container);
    this.setHtml(`
      <div class="result-panel">
        <h2 class="result-title"></h2>
        <div class="result-count">
          <span class="result-number black-text" id="resultBlack">0</span>
          <span>—</span>
          <span class="result-number white-text" id="resultWhite">0</span>
        </div>
        <div class="result-actions">
          <button id="againButton" class="primary-button" type="button">
            <span>${t("playAgain")}</span>
          </button>
          <button id="resultMenuButton" class="secondary-button" type="button">
            ${t("changeMode")}
          </button>
        </div>
      </div>
    `);
    this.title = this.find(".result-title").get(0) as HTMLElement;
    this.blackCount = this.find("#resultBlack").get(0) as HTMLElement;
    this.whiteCount = this.find("#resultWhite").get(0) as HTMLElement;
    this.setup({
      events: {
        "click #againButton": actions.onAgain,
        "click #resultMenuButton": actions.onMenu,
      },
    });
  }

  showResult(result: "black" | "white" | "draw", black: number, white: number) {
    this.title.textContent =
      result === "black"
        ? t("blackWins")
        : result === "white"
          ? t("whiteWins")
          : t("draw");
    this.blackCount.textContent = String(black);
    this.whiteCount.textContent = String(white);
    this.show();
  }

  show() {
    this.container.classList.remove("hidden");
  }

  hide() {
    this.container.classList.add("hidden");
  }
}
