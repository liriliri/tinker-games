import lpad from 'licia/lpad'
import { t } from 'tinker-share/lib/i18n'
import { stageSelectCount } from '../game/levels/randomStage'
import { STAGES } from '../game/levels/stages'
import { MenuPanel } from './menuPanel'
import { MenuRuins } from './menuRuins'

const TITLE_BANNER = 'images/title_banner.png'

export function preloadMenuAssets() {
  return new Promise<void>((resolve) => {
    const image = new Image()
    image.onload = () => resolve()
    image.onerror = () => resolve()
    image.src = TITLE_BANNER
  })
}

export class MainMenu extends MenuPanel {
  // 00 is endless mode; 01 onward selects campaign stages.
  private selectedStage = 1
  private readonly ruins: MenuRuins
  private readonly stageValue: HTMLElement
  private readonly controls: HTMLElement

  constructor(
    container: HTMLElement,
    private readonly onStart: (players: 1 | 2, stage: number) => void,
  ) {
    super(container, `
      <div class="menu-main">
        <img class="menu-banner" src="${TITLE_BANNER}" alt="BATTLE TANK" draggable="false" />
        <div class="menu-body fc-menu">
          <ul class="fc-options" role="menu">
            <li class="fc-option" id="menu-stage" role="none">
              <span class="fc-cursor" aria-hidden="true"
                ><img src="images/menu_cursor.png" alt="" draggable="false"
              /></span>
              <button class="fc-label fc-stage" type="button" role="menuitem">
                <span data-i18n="stage">STAGE</span>
                <span id="menu-stage-value">01</span>
              </button>
            </li>
            <li class="fc-option" role="none">
              <span class="fc-cursor" aria-hidden="true"
                ><img src="images/menu_cursor.png" alt="" draggable="false"
              /></span>
              <button
                class="fc-label"
                id="button-one-player"
                type="button"
                role="menuitem"
                data-i18n="onePlayer"
              >
                1 PLAYER
              </button>
            </li>
            <li class="fc-option" role="none">
              <span class="fc-cursor" aria-hidden="true"
                ><img src="images/menu_cursor.png" alt="" draggable="false"
              /></span>
              <button
                class="fc-label"
                id="button-two-players"
                type="button"
                role="menuitem"
                data-i18n="twoPlayers"
              >
                2 PLAYERS
              </button>
            </li>
          </ul>
        </div>
      </div>
      <footer class="fc-controls">
        <p class="fc-controls-line fc-controls-line--p1" data-i18n="p1Controls">
          P1 · WASD MOVE · J FIRE
        </p>
        <p class="fc-controls-line fc-controls-line--p2" data-i18n="p2Controls">
          P2 · ARROWS MOVE · / FIRE
        </p>
      </footer>
      <div class="menu-ruins" aria-hidden="true">
        <canvas id="menu-ruins-canvas" class="menu-ruins-canvas"></canvas>
      </div>
    `)
    const banner = this.find('.menu-banner').get(0) as HTMLImageElement
    banner.alt = t('title')
    this.ruins = new MenuRuins(
      this.find('#menu-ruins-canvas').get(0) as HTMLCanvasElement,
    )
    this.stageValue = this.find('#menu-stage-value').get(0) as HTMLElement
    this.controls = this.find('.fc-controls-line--p1').get(0) as HTMLElement

    this.setup({
      events: {
        'click #button-one-player': () => onStart(1, this.selectedStage),
        'click #button-two-players': () => onStart(2, this.selectedStage),
        'click #menu-stage button': () => {
          this.setFocus(0)
          this.selectStage(this.selectedStage + 1)
        },
      },
    })
    this.selectStage(this.selectedStage)
  }

  show() {
    super.show()
    this.ruins.start()
  }

  hide() {
    super.hide()
    this.ruins.stop()
  }

  destroy() {
    this.ruins.destroy()
    super.destroy()
  }

  moveHorizontal(delta: number) {
    if (this.focusIndex === 0) this.selectStage(this.selectedStage + delta)
  }

  confirm() {
    if (this.focusIndex === 0) {
      this.onStart(1, this.selectedStage)
    } else {
      super.confirm()
    }
  }

  setTouchControls(active: boolean) {
    const key = active ? 'touchControls' : 'p1Controls'
    if (this.controls.dataset.i18n === key) return
    this.controls.dataset.i18n = key
    this.controls.textContent = t(key)
  }

  private selectStage(index: number) {
    const count = stageSelectCount(STAGES.length)
    this.selectedStage = ((index % count) + count) % count
    this.stageValue.textContent = lpad(String(this.selectedStage), 2, '0')
  }
}
