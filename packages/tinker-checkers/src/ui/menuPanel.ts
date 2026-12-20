import Component from "licia/Component";
import each from "licia/each";
import type { Difficulty } from "../game/ai";
import type { Mode } from "../game/state";
import { t } from "tinker-share/lib/i18n";

/** The event licia's delegated handlers receive. */
type UiEvent = {
  /** The element that matched the delegated selector. */
  curTarget: HTMLElement;
  /** The original DOM event. */
  origEvent: Event;
};

export type MenuPanelActions = {
  onStart: () => void;
  onMode: (mode: Mode) => void;
  onDifficulty: (difficulty: Difficulty) => void;
};

/** The start screen: match mode, computer level and the start button. */
export class MenuPanel extends Component {
  private readonly difficultySetting: HTMLElement;

  constructor(container: HTMLElement, actions: MenuPanelActions) {
    super(container);
    this.setHtml(`
      <div class="menu-panel">
        <div class="settings-grid">
          <div class="setting">
            <label>${t("mode")}</label>
            <div class="segmented">
              <button class="choice selected" data-mode="pvp" type="button">
                <span>${t("local")}</span>
              </button>
              <button class="choice" data-mode="pve" type="button">
                <span>${t("computer")}</span>
              </button>
            </div>
          </div>
          <div class="setting" id="difficultySetting">
            <label>${t("difficulty")}</label>
            <div class="segmented">
              <button class="choice" data-difficulty="easy" type="button">
                <span>${t("easy")}</span>
              </button>
              <button
                class="choice selected"
                data-difficulty="normal"
                type="button"
              >
                <span>${t("normal")}</span>
              </button>
              <button class="choice" data-difficulty="hard" type="button">
                <span>${t("hard")}</span>
              </button>
            </div>
          </div>
        </div>
        <button id="startButton" class="primary-button" type="button">
          <span>${t("start")}</span><span class="button-piece-mark" aria-hidden="true"></span>
        </button>
      </div>
    `);
    this.difficultySetting = this.find(
      "#difficultySetting",
    ).get(0) as HTMLElement;
    this.setup({
      events: {
        "click [data-mode]": (event: UiEvent) =>
          actions.onMode(event.curTarget.dataset.mode as Mode),
        "click [data-difficulty]": (event: UiEvent) =>
          actions.onDifficulty(
            event.curTarget.dataset.difficulty as Difficulty,
          ),
        "click #startButton": actions.onStart,
      },
    });
  }

  setMode(mode: Mode) {
    each(this.container.querySelectorAll<HTMLElement>("[data-mode]"), (element) => {
      element.classList.toggle("selected", element.dataset.mode === mode);
    });
    this.difficultySetting.classList.toggle("disabled", mode !== "pve");
  }

  setDifficulty(difficulty: Difficulty) {
    each(
      this.container.querySelectorAll<HTMLElement>("[data-difficulty]"),
      (element) => {
        element.classList.toggle(
          "selected",
          element.dataset.difficulty === difficulty,
        );
      },
    );
  }

  show() {
    this.container.classList.remove("hidden");
  }

  hide() {
    this.container.classList.add("hidden");
  }

}
