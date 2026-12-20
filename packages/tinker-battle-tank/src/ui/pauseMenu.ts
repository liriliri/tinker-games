import { MenuPanel } from './menuPanel'

export class PauseMenu extends MenuPanel {
  constructor(
    container: HTMLElement,
    onResume: () => void,
    onMenu: () => void,
  ) {
    super(container, `
      <h2 class="popup-title" data-i18n="paused">PAUSED</h2>
      <ul class="fc-options fc-options--popup" role="menu">
        <li class="fc-option" role="none">
          <span class="fc-cursor fc-cursor--block" aria-hidden="true"></span>
          <button
            class="fc-label"
            id="button-resume"
            type="button"
            role="menuitem"
            data-i18n="resume"
          >
            RESUME
          </button>
        </li>
        <li class="fc-option" role="none">
          <span class="fc-cursor fc-cursor--block" aria-hidden="true"></span>
          <button
            class="fc-label"
            id="button-pause-menu"
            type="button"
            role="menuitem"
            data-i18n="menu"
          >
            MENU
          </button>
        </li>
      </ul>
    `)
    this.setup({
      events: {
        'click #button-resume': onResume,
        'click #button-pause-menu': onMenu,
      },
    })
  }
}
