import type { GameOverReason } from '../game/types'
import Component from 'licia/Component'
import { isTouchPrimary } from 'tinker-share/lib/device'
import { gamepads } from 'tinker-share/lib/gamepad'
import { t } from 'tinker-share/lib/i18n'
import { MENU_GAMEPAD_DEADZONE, readPadAxes } from '../lib/input'
import { BattleHud } from './battleHud'
import { GameOver } from './gameOver'
import { MainMenu } from './mainMenu'
import type { MenuPanel } from './menuPanel'
import { PauseMenu } from './pauseMenu'

export class GameUI extends Component {
  readonly battleHud: BattleHud
  private readonly mainMenu: MainMenu
  private readonly pauseMenu: PauseMenu
  private readonly gameOver: GameOver
  private readonly overlay: HTMLElement
  private readonly curtain: HTMLElement
  private readonly curtainText: HTMLElement
  private activePanel: MenuPanel | null = null
  private prevPad = idlePadState()

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div id="hud" class="hud" hidden></div>
      <div id="curtain" class="curtain"><span id="curtain-text"></span></div>
      <div id="overlay" class="overlay" hidden>
        <section id="panel-menu" class="panel panel--menu" hidden></section>
        <section id="panel-pause" class="panel panel--popup" hidden></section>
        <section id="panel-over" class="panel panel--popup" hidden></section>
      </div>
    `)
    const get = (id: string) => this.find(`#${id}`).get(0) as HTMLElement
    this.battleHud = new BattleHud(get('hud'))
    this.mainMenu = new MainMenu(get('panel-menu'), (count, stageIndex) =>
      this.emit('start', count, stageIndex),
    )
    this.pauseMenu = new PauseMenu(
      get('panel-pause'),
      () => this.emit('resume'),
      () => this.emit('menu'),
    )
    this.gameOver = new GameOver(
      get('panel-over'),
      () => this.emit('restart'),
      () => this.emit('menu'),
    )
    this.overlay = get('overlay')
    this.curtain = get('curtain')
    this.curtainText = get('curtain-text')

    this.setTouchControls(isTouchPrimary())
    for (const element of container.querySelectorAll<HTMLElement>(
      '[data-i18n]',
    )) {
      const key = element.dataset.i18n as Parameters<typeof t>[0]
      element.textContent = t(key)
    }
    window.addEventListener('keydown', this.onKeyDown)
  }

  destroy() {
    window.removeEventListener('keydown', this.onKeyDown)
    this.hideOverlay()
    this.battleHud.destroy()
    this.mainMenu.destroy()
    this.pauseMenu.destroy()
    this.gameOver.destroy()
    super.destroy()
  }

  setTouchControls(active: boolean) {
    this.mainMenu.setTouchControls(active)
  }

  showCurtain(text: string, options?: { instant?: boolean }) {
    this.curtainText.textContent = text
    this.curtain.classList.toggle('is-instant', options?.instant === true)
    this.curtain.classList.add('is-visible')
  }

  hideCurtain() {
    // Allow the fade-out transition after an instant show.
    this.curtain.classList.remove('is-instant')
    void this.curtain.offsetWidth
    this.curtain.classList.remove('is-visible')
  }

  showMenu() {
    this.showPanel(this.mainMenu)
  }

  showPause() {
    this.showPanel(this.pauseMenu)
  }

  showGameOver(reason: GameOverReason, score: number) {
    this.gameOver.setResult(reason, score)
    this.showPanel(this.gameOver)
  }

  private showPanel(panel: MenuPanel) {
    this.activePanel?.hide()
    this.activePanel = panel
    this.overlay.hidden = false
    const isMainMenu = panel === this.mainMenu
    this.overlay.classList.toggle('is-menu', isMainMenu)
    document.body.classList.toggle('is-stage-hidden', isMainMenu)
    panel.show()
    // A held Start that opens pause must not also confirm Resume.
    if (!isMainMenu) this.prevPad = this.readPadUiState()
  }

  hideOverlay(options?: { revealCanvas?: boolean }) {
    this.activePanel?.hide()
    this.activePanel = null
    this.overlay.hidden = true
    this.overlay.classList.remove('is-menu')
    document.body.classList.toggle(
      'is-stage-hidden',
      options?.revealCanvas === false,
    )
  }

  revealCanvas() {
    document.body.classList.remove('is-stage-hidden')
  }

  private onKeyDown = (event: KeyboardEvent) => {
    const panel = this.activePanel
    if (!panel) return

    switch (event.code) {
      case 'ArrowUp':
      case 'KeyW':
        panel.moveFocus(-1)
        break
      case 'ArrowDown':
      case 'KeyS':
        panel.moveFocus(1)
        break
      case 'ArrowLeft':
      case 'KeyA':
        if (panel !== this.mainMenu) return
        this.mainMenu.moveHorizontal(-1)
        break
      case 'ArrowRight':
      case 'KeyD':
        if (panel !== this.mainMenu) return
        this.mainMenu.moveHorizontal(1)
        break
      case 'Enter':
      case 'Space':
      case 'KeyJ':
        panel.confirm()
        break
      default:
        return
    }
    event.preventDefault()
  }

  updateMenu() {
    const panel = this.activePanel
    if (!panel) return
    const state = this.readPadUiState()
    const previous = this.prevPad
    this.prevPad = state

    if (state.up && !previous.up) panel.moveFocus(-1)
    if (state.down && !previous.down) panel.moveFocus(1)
    if (panel === this.mainMenu) {
      if (state.left && !previous.left) this.mainMenu.moveHorizontal(-1)
      if (state.right && !previous.right) this.mainMenu.moveHorizontal(1)
    }
    if (state.confirm && !previous.confirm) panel.confirm()
  }

  private readPadUiState(): PadUiState {
    let up = false
    let down = false
    let left = false
    let right = false
    let confirm = false

    for (const pad of gamepads.getAll()) {
      const { x, y } = readPadAxes(pad, MENU_GAMEPAD_DEADZONE)
      if (y < 0) up = true
      if (y > 0) down = true
      if (x < 0) left = true
      if (x > 0) right = true
      if (pad.A || pad.B || pad.start) {
        confirm = true
      }
    }

    return { up, down, left, right, confirm }
  }
}

interface PadUiState {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
  confirm: boolean
}

function idlePadState(): PadUiState {
  return { up: false, down: false, left: false, right: false, confirm: false }
}
