import $class from 'licia/$class'
import contain from 'licia/contain'
import each from 'licia/each'
import lpad from 'licia/lpad'
import { isTouchPrimary } from 'tinker-share/lib/device'
import { stageSelectCount } from '../game/randomStage'
import { STAGES } from '../game/stages'
import { MENU_GAMEPAD_DEADZONE, readPadAxes } from '../lib/gamepad'
import { t } from '../lib/i18n'
import { MenuRuins } from './menuRuins'

interface HudCallbacks {
  onStart(playerCount: 1 | 2, stageIndex: number): void
  onRestart(): void
  onMenu(): void
  onResume(): void
}

interface PlayerStats {
  lives: number
  score: number
}

type MenuFocus = 'stage' | 'one' | 'two'

/** Drives the DOM overlay: menu, HUD read-outs and the end-of-stage screens. */
export class Hud {
  private readonly hud = document.getElementById('hud') as HTMLElement
  private readonly overlay = document.getElementById('overlay') as HTMLElement
  private readonly curtain = document.getElementById('curtain') as HTMLElement
  private readonly curtainText = document.getElementById(
    'curtain-text',
  ) as HTMLElement
  private readonly menuStage = document.getElementById(
    'menu-stage',
  ) as HTMLElement | null
  private readonly menuStageValue = document.getElementById(
    'menu-stage-value',
  ) as HTMLElement | null

  private readonly panels = {
    menu: document.getElementById('panel-menu') as HTMLElement,
    pause: document.getElementById('panel-pause') as HTMLElement,
    over: document.getElementById('panel-over') as HTMLElement,
  }

  private readonly stageNumber = document.getElementById(
    'stage-number',
  ) as HTMLElement
  private readonly enemyCount = document.getElementById(
    'enemy-count',
  ) as HTMLElement
  private readonly playerCards = [
    document.getElementById('player-card-1') as HTMLElement,
    document.getElementById('player-card-2') as HTMLElement,
  ]
  private readonly playerLives = [
    document.getElementById('p1-lives') as HTMLElement,
    document.getElementById('p2-lives') as HTMLElement,
  ]
  private readonly playerScores = [
    document.getElementById('p1-score') as HTMLElement,
    document.getElementById('p2-score') as HTMLElement,
  ]
  private readonly overDetail = document.getElementById(
    'over-detail',
  ) as HTMLElement

  /** Menu index: 0 = endless 00, 1..N = campaign 01..N. */
  private selectedStage = 1
  private playerCount = 1
  private readonly onePlayerButton = document.getElementById(
    'button-one-player',
  ) as HTMLButtonElement
  private readonly twoPlayersButton = document.getElementById(
    'button-two-players',
  ) as HTMLButtonElement
  private readonly p1ControlsLine = document.querySelector<HTMLElement>(
    '.fc-controls-line--p1',
  ) as HTMLElement
  private readonly menuOptions = Array.from(
    document.querySelectorAll<HTMLElement>('.fc-option[data-menu-focus]'),
  )
  /** Pause / game-over option lists, keyed by the panel they belong to. */
  private readonly popupOptions = {
    pause: Array.from(
      document.querySelectorAll<HTMLElement>(
        '#panel-pause .fc-option[data-popup-focus]',
      ),
    ),
    over: Array.from(
      document.querySelectorAll<HTMLElement>(
        '#panel-over .fc-option[data-popup-focus]',
      ),
    ),
  }

  private readonly callbacks: HudCallbacks
  private menuActive = false
  private menuFocus: MenuFocus = 'stage'
  /** Which popup (if any) currently owns the keyboard cursor. */
  private popupActive: 'pause' | 'over' | null = null
  private popupFocusIndex = 0
  private prevPad = idlePadState()
  private readonly menuRuins: MenuRuins | null

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks
    const ruinsCanvas = document.getElementById(
      'menu-ruins-canvas',
    ) as HTMLCanvasElement | null
    this.menuRuins = ruinsCanvas ? new MenuRuins(ruinsCanvas) : null
    this.selectStage(this.selectedStage)

    // A phone or tablet has no keyboard, so the on-screen controls lead.
    if (isTouchPrimary()) this.setTouchControls(true)

    this.onePlayerButton.addEventListener('click', () => {
      callbacks.onStart(1, this.selectedStage)
    })
    this.twoPlayersButton.addEventListener('click', () => {
      callbacks.onStart(2, this.selectedStage)
    })
    this.menuStage?.querySelector('button')?.addEventListener('click', () => {
      this.setMenuFocus('stage')
      // Click cycles forward so mouse users can change stage without keys.
      this.selectStage(this.selectedStage + 1)
    })
    document.getElementById('button-restart')!.addEventListener('click', () => {
      callbacks.onRestart()
    })
    document
      .getElementById('button-over-menu')!
      .addEventListener('click', () => {
        callbacks.onMenu()
      })
    document.getElementById('button-resume')!.addEventListener('click', () => {
      callbacks.onResume()
    })
    document
      .getElementById('button-pause-menu')!
      .addEventListener('click', () => {
        callbacks.onMenu()
      })

    each(this.menuOptions, (option) => {
      option.addEventListener('mouseenter', () => {
        if (!this.menuActive) return
        const focus = option.dataset.menuFocus as MenuFocus | undefined
        if (focus) this.setMenuFocus(focus)
      })
    })

    // Hovering a popup option moves the same cursor the keyboard drives.
    each([...this.popupOptions.pause, ...this.popupOptions.over], (option) => {
      option.addEventListener('mouseenter', () => {
        const panel = this.popupActive
        if (!panel) return
        const index = this.popupOptions[panel].indexOf(option)
        if (index < 0) return
        this.setPopupFocus(index)
      })
    })

    window.addEventListener('keydown', this.onMenuKeyDown)
    this.applyTranslations()
  }

  /**
   * Poll gamepad for menu / pause / game-over UI (called from the game loop).
   */
  updateMenu() {
    if (this.popupActive) {
      this.pollPopupGamepad()
      return
    }
    if (!this.menuActive) return
    this.pollMenuGamepad()
  }

  private selectStage(index: number) {
    const count = stageSelectCount(STAGES.length)
    this.selectedStage = ((index % count) + count) % count
    if (this.menuStageValue) {
      this.menuStageValue.textContent = lpad(String(this.selectedStage), 2, '0')
    }
  }

  applyTranslations() {
    document.title = t('title')
    const banner = document.querySelector<HTMLImageElement>('.menu-banner')
    if (banner) banner.alt = t('title')
    each(document.querySelectorAll('[data-i18n]'), (element) => {
      const key = element.getAttribute('data-i18n') as Parameters<typeof t>[0]
      element.textContent = t(key)
    })
  }

  setPlayerCount(count: number) {
    this.playerCount = count
    this.playerCards[1].hidden = count < 2
  }

  setTouchControls(active: boolean) {
    const key = active ? 'touchControls' : 'p1Controls'
    if (this.p1ControlsLine.dataset.i18n === key) return
    this.p1ControlsLine.dataset.i18n = key
    this.p1ControlsLine.textContent = t(key)
  }

  showHud() {
    this.hud.hidden = false
    this.playerCards[0].hidden = false
    this.playerCards[1].hidden = this.playerCount < 2
  }

  hideHud() {
    this.hud.hidden = true
  }

  setStage(stage: number | string) {
    this.stageNumber.textContent =
      typeof stage === 'number' ? lpad(String(stage), 2, '0') : stage
  }

  setEnemyCount(remaining: number) {
    this.enemyCount.textContent = String(remaining)
  }

  setPlayerStats(index: 0 | 1, stats: PlayerStats) {
    this.playerLives[index].textContent = String(stats.lives)
    this.playerScores[index].textContent = String(stats.score)
  }

  showCurtain(text: string, options?: { instant?: boolean }) {
    this.curtainText.textContent = text
    if (options?.instant) $class.add(this.curtain, 'is-instant')
    else $class.remove(this.curtain, 'is-instant')
    $class.add(this.curtain, 'is-visible')
  }

  hideCurtain() {
    // Allow the fade-out transition after an instant show.
    $class.remove(this.curtain, 'is-instant')
    void this.curtain.offsetWidth
    $class.remove(this.curtain, 'is-visible')
  }

  private showPanel(name: keyof Hud['panels']) {
    this.overlay.hidden = false
    // Switching panels always releases the popup cursor, so returning to the
    // main menu hands the keyboard back to it. openPopup re-arms it.
    this.closePopup()
    for (const [key, panel] of Object.entries(this.panels)) {
      panel.hidden = key !== name
    }
  }

  /** Release the popup cursor and clear its highlight. */
  private closePopup() {
    this.popupActive = null
    each([...this.popupOptions.pause, ...this.popupOptions.over], (option) => {
      $class.remove(option, 'is-focused')
    })
  }

  private hidePanels() {
    this.overlay.hidden = true
    this.closePopup()
    for (const panel of Object.values(this.panels)) {
      panel.hidden = true
    }
  }

  showMenu() {
    this.menuActive = true
    document.body.classList.add('is-menu')
    this.selectStage(this.selectedStage)
    this.setMenuFocus('stage')
    this.showPanel('menu')
    this.menuRuins?.start()
  }

  showPause() {
    this.stopMenu()
    this.showPanel('pause')
    this.openPopup('pause')
  }

  showGameOver(reason: 'eagle' | 'dead' | 'victory', score: number) {
    this.stopMenu()
    const detail =
      reason === 'victory'
        ? t('allCleared')
        : t(reason === 'eagle' ? 'eagleDestroyed' : 'allDead')
    this.overDetail.textContent = `${detail} · ${t('score')} ${score}`
    this.showPanel('over')
    this.openPopup('over')
  }

  /** Give a popup panel the keyboard cursor, starting on its first option. */
  private openPopup(panel: 'pause' | 'over') {
    this.popupActive = panel
    this.setPopupFocus(0)
    // Seed edges so a held Start that opened pause cannot also confirm Resume.
    this.prevPad = this.readPadUiState()
  }

  private setPopupFocus(index: number) {
    const panel = this.popupActive
    if (!panel) return
    const options = this.popupOptions[panel]
    if (options.length === 0) return
    this.popupFocusIndex =
      ((index % options.length) + options.length) % options.length
    each(options, (option, optionIndex) => {
      if (optionIndex === this.popupFocusIndex) {
        $class.add(option, 'is-focused')
      } else {
        $class.remove(option, 'is-focused')
      }
    })
  }

  /** Trigger the popup option the cursor is on. */
  private confirmPopupFocus() {
    const panel = this.popupActive
    if (!panel) return
    const option = this.popupOptions[panel][this.popupFocusIndex]
    const button = option?.querySelector('button')
    if (button) button.click()
  }

  /**
   * Dismiss menu / pause panels.
   * Pass `revealCanvas: false` when a stage curtain already covers the screen
   * so the empty battlefield never flashes before terrain is ready.
   */
  hideOverlay(options?: { revealCanvas?: boolean }) {
    this.menuActive = false
    this.menuRuins?.stop()
    if (options?.revealCanvas === false) {
      document.body.classList.add('is-menu')
    } else {
      document.body.classList.remove('is-menu')
    }
    this.hidePanels()
  }

  /** Allow the WebGL stage to paint (usually under an opaque curtain). */
  revealCanvas() {
    document.body.classList.remove('is-menu')
  }

  private stopMenu() {
    this.menuActive = false
    this.menuRuins?.stop()
    document.body.classList.remove('is-menu')
  }

  private menuFocusOrder(): MenuFocus[] {
    return ['stage', 'one', 'two']
  }

  private setMenuFocus(focus: MenuFocus) {
    const order = this.menuFocusOrder()
    this.menuFocus = contain(order, focus) ? focus : order[0]
    each(this.menuOptions, (option) => {
      if (option.dataset.menuFocus === this.menuFocus) {
        $class.add(option, 'is-focused')
      } else {
        $class.remove(option, 'is-focused')
      }
    })
  }

  private moveMenuFocus(delta: number) {
    const order = this.menuFocusOrder()
    const index = order.indexOf(this.menuFocus)
    const next = order[(index + delta + order.length) % order.length]
    this.setMenuFocus(next)
  }

  private confirmMenuFocus() {
    switch (this.menuFocus) {
      case 'one':
      case 'stage':
        this.callbacks.onStart(1, this.selectedStage)
        break
      case 'two':
        this.callbacks.onStart(2, this.selectedStage)
        break
    }
  }

  private onMenuKeyDown = (event: KeyboardEvent) => {
    if (this.popupActive) {
      this.onPopupKeyDown(event)
      return
    }
    if (!this.menuActive) return
    switch (event.code) {
      case 'ArrowUp':
      case 'KeyW':
        event.preventDefault()
        this.moveMenuFocus(-1)
        break
      case 'ArrowDown':
      case 'KeyS':
        event.preventDefault()
        this.moveMenuFocus(1)
        break
      case 'ArrowLeft':
      case 'KeyA':
        event.preventDefault()
        if (this.menuFocus === 'stage') this.selectStage(this.selectedStage - 1)
        break
      case 'ArrowRight':
      case 'KeyD':
        event.preventDefault()
        if (this.menuFocus === 'stage') this.selectStage(this.selectedStage + 1)
        break
      case 'Enter':
      case 'Space':
      case 'KeyJ':
        event.preventDefault()
        this.confirmMenuFocus()
        break
      default:
        break
    }
  }

  /** Popup panels drive their own cursor: up/down to move, enter to pick. */
  private onPopupKeyDown(event: KeyboardEvent) {
    switch (event.code) {
      case 'ArrowUp':
      case 'KeyW':
        event.preventDefault()
        this.setPopupFocus(this.popupFocusIndex - 1)
        break
      case 'ArrowDown':
      case 'KeyS':
        event.preventDefault()
        this.setPopupFocus(this.popupFocusIndex + 1)
        break
      case 'Enter':
      case 'Space':
      case 'KeyJ':
        event.preventDefault()
        this.confirmPopupFocus()
        break
      default:
        break
    }
  }

  private pollMenuGamepad() {
    const state = this.readPadUiState()

    if (state.up && !this.prevPad.up) this.moveMenuFocus(-1)
    if (state.down && !this.prevPad.down) this.moveMenuFocus(1)
    if (state.left && !this.prevPad.left && this.menuFocus === 'stage') {
      this.selectStage(this.selectedStage - 1)
    }
    if (state.right && !this.prevPad.right && this.menuFocus === 'stage') {
      this.selectStage(this.selectedStage + 1)
    }
    if (state.confirm && !this.prevPad.confirm) this.confirmMenuFocus()

    this.prevPad = state
  }

  private pollPopupGamepad() {
    const state = this.readPadUiState()

    if (state.up && !this.prevPad.up) {
      this.setPopupFocus(this.popupFocusIndex - 1)
    }
    if (state.down && !this.prevPad.down) {
      this.setPopupFocus(this.popupFocusIndex + 1)
    }
    if (state.confirm && !this.prevPad.confirm) this.confirmPopupFocus()

    this.prevPad = state
  }

  private readPadUiState(): PadUiState {
    const pads = navigator.getGamepads?.()
    if (!pads) return idlePadState()

    let up = false
    let down = false
    let left = false
    let right = false
    let confirm = false

    for (const pad of pads) {
      if (!pad) continue
      const { x, y } = readPadAxes(pad, MENU_GAMEPAD_DEADZONE)
      if (y < 0) up = true
      if (y > 0) down = true
      if (x < 0) left = true
      if (x > 0) right = true
      if (
        pad.buttons[0]?.pressed ||
        pad.buttons[1]?.pressed ||
        pad.buttons[9]?.pressed
      ) {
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
