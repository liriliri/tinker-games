import { t } from 'tinker-share/lib/i18n'
import { MenuPanel } from './menuPanel'

export class GameOverScreen extends MenuPanel {
  private readonly detail: HTMLElement

  constructor(
    container: HTMLElement,
    onRestart: () => void,
    onMenu: () => void,
  ) {
    super(container, `
      <h2 class="popup-title popup-title--danger" data-i18n="gameOver">GAME OVER</h2>
      <p class="popup-detail" id="over-detail"></p>
      <ul class="fc-options fc-options--popup" role="menu">
        <li class="fc-option" role="none">
          <span class="fc-cursor fc-cursor--block" aria-hidden="true"></span>
          <button
            class="fc-label"
            id="button-restart"
            type="button"
            role="menuitem"
            data-i18n="restart"
          >
            RESTART
          </button>
        </li>
        <li class="fc-option" role="none">
          <span class="fc-cursor fc-cursor--block" aria-hidden="true"></span>
          <button
            class="fc-label"
            id="button-over-menu"
            type="button"
            role="menuitem"
            data-i18n="menu"
          >
            MENU
          </button>
        </li>
      </ul>
    `)
    this.detail = this.find('#over-detail').get(0) as HTMLElement
    this.setup({
      events: {
        'click #button-restart': onRestart,
        'click #button-over-menu': onMenu,
      },
    })
  }

  setResult(reason: 'eagle' | 'dead' | 'victory', score: number) {
    const detail =
      reason === 'victory'
        ? t('allCleared')
        : t(reason === 'eagle' ? 'eagleDestroyed' : 'allDead')
    this.detail.textContent = `${detail} · ${t('score')} ${score}`
  }
}
