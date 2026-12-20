import Component from "licia/Component";
import { t } from "tinker-share/lib/i18n";

export type ResultPanelActions = {
  onAgain: () => void;
  onMenu: () => void;
};

/** The end-of-match panel: who won, and what to do next. */
export class ResultPanel extends Component {
  private readonly title: HTMLElement;

  constructor(container: HTMLElement, actions: ResultPanelActions) {
    super(container);
    this.setHtml(`
      <div class="result-panel">
        <div class="panel-kicker">${t("gameOver")}</div>
        <h2 class="result-title"></h2>
        <div class="result-actions">
          <button id="againButton" class="primary-button" type="button">
            <span>${t("playAgain")}</span><span aria-hidden="true">↗</span>
          </button>
          <button id="resultMenuButton" class="secondary-button" type="button">
            ${t("changeMode")}
          </button>
        </div>
      </div>
    `);
    this.title = this.find(".result-title").get(0) as HTMLElement;
    this.setup({
      events: {
        "click #againButton": actions.onAgain,
        "click #resultMenuButton": actions.onMenu,
      },
    });
  }

  showResult(result: "dark" | "light" | "draw") {
    this.title.textContent =
      result === "dark"
        ? t("blackWins")
        : result === "light"
          ? t("whiteWins")
          : t("draw");
    this.show();
  }

  show() {
    this.container.classList.remove("hidden");
  }

  hide() {
    this.container.classList.add("hidden");
  }

}
