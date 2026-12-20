import Component from "licia/Component";
import { t } from "tinker-share/lib/i18n";

export type TopBarActions = {
  onMenu: () => void;
  onUndo: () => void;
  onToggleSound: () => void;
};

/** The bar above the board: menu, undo and the sound toggle. */
export class TopBar extends Component {
  private readonly undoButton: HTMLButtonElement;
  private readonly soundButton: HTMLButtonElement;

  constructor(container: HTMLElement, actions: TopBarActions) {
    super(container);
    this.setHtml(`
      <button id="menuButton" class="text-button" type="button">${t("menu")}</button>
      <div class="top-actions">
        <button id="undoButton" class="text-button" type="button">${t("undo")}</button>
        <button
          id="soundButton"
          class="text-button icon-button"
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
    this.undoButton = this.find("#undoButton").get(0) as HTMLButtonElement;
    this.soundButton = this.find("#soundButton").get(0) as HTMLButtonElement;
    this.setup({
      events: {
        "click #menuButton": actions.onMenu,
        "click #undoButton": actions.onUndo,
        "click #soundButton": actions.onToggleSound,
      },
    });
  }

  setUndoEnabled(enabled: boolean) {
    this.undoButton.disabled = !enabled;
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
