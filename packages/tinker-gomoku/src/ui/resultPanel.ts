import Component from "licia/Component";
import { t } from "tinker-share/lib/i18n";

export type ResultPanelActions = {
  onAgain: () => void;
  onMenu: () => void;
};

/** The end-of-match panel: who won, and what to do next. */
export class ResultPanel extends Component {
  private readonly title: HTMLElement;
  private readonly detail: HTMLElement;

  constructor(container: HTMLElement, actions: ResultPanelActions) {
    super(container);
    this.setHtml(`
      <div class="result-panel">
        <h2 class="result-title"></h2>
        <p class="result-detail"></p>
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
    this.detail = this.find(".result-detail").get(0) as HTMLElement;
    this.setup({
      events: {
        "click #againButton": actions.onAgain,
        "click #resultMenuButton": actions.onMenu,
      },
    });
  }

  /** A draw carries a line of its own; a win does not. */
  showResult(result: "black" | "white" | "draw") {
    this.title.textContent =
      result === "black"
        ? t("blackWins")
        : result === "white"
          ? t("whiteWins")
          : t("draw");
    this.detail.textContent = result === "draw" ? t("full") : "";
    this.detail.hidden = result !== "draw";
    this.show();
  }

  show() {
    this.container.classList.remove("hidden");
  }

  hide() {
    this.container.classList.add("hidden");
  }
}
