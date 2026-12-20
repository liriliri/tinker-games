import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'
import { randomEntryIndex } from '../game/car/teams'
import { DEFAULT_QUALITY } from '../game/rendering/quality'
import type { RaceSession } from '../game/session'
import type { FrontEndConfig } from '../game/types'
import { HUD } from './hud'
import type { HUDAttach } from './hudTypes'
import { MainMenu } from './mainMenu'
import type { MenuActions, MenuPanel } from './menuPanel'
import { PauseMenu } from './pauseMenu'
import { RaceResults } from './raceResults'
import { RaceSetup } from './raceSetup'
import { SettingsMenu } from './settingsMenu'

type Screen = 'title' | 'setup' | 'pause' | 'settings' | 'results'

const ATTRACT_ANGLE = 1.3
/** Bounded sway around it: alive, but never wanders out of composition. */
const ATTRACT_SWAY = 0.085
const ATTRACT_RATE = 0.085

/** The game shell: title, setup, pause, settings and results. It drives the engine through the documented public API only — `engine.frozen`, `rig.setMode`, `hud.setVisible`, `audio.setMasterVolume` — so it stays valid as those modules evolve. */
export class GameUI extends Component {
  private session!: RaceSession
  private screen: Screen | null = null
  private hidden = true
  private config!: FrontEndConfig
  private readonly menuRoot: HTMLDivElement
  private resultsTimer?: number
  private introTimers: number[] = []
  private readonly onKeyDown = (event: KeyboardEvent) => this._key(event)
  private readonly scrim: HTMLDivElement
  private activePanel: MenuPanel | null = null
  private readonly menuActions: MenuActions = {
    activate: (action) => this._act(action),
    select: (group, value, element) => this._set(group, value, element),
    setVolume: (volume) => {
      this.config.volume = volume
      this.engine?.audio?.setMasterVolume?.(volume)
    },
  }
  private _attractT: number | null = null
  private _settingsFrom: Screen | null = null

  private loading: HTMLDivElement | null = null
  private loadingTimer?: number

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div id="formula-loading" class="formula-loading">
        <div class="formula-loading-title">FORMULA GP</div>
        <div class="formula-loading-message">${t('buildingCircuit')}</div>
      </div>
      <div id="formula-frontend" class="hidden">
        <div class="scrim"></div>
      </div>
    `)
    this.loading = this.find('#formula-loading').get(0) as HTMLDivElement
    this.menuRoot = this.find('#formula-frontend').get(0) as HTMLDivElement
    this.scrim = this.find('.scrim').get(0) as HTMLDivElement
  }

  hideLoading(): void {
    const overlay = this.loading
    if (!overlay) return
    overlay.classList.add('is-loaded')
    this.loadingTimer = window.setTimeout(() => {
      overlay.remove()
      this.loading = null
    }, 550)
  }

  showLoadError(error: unknown): void {
    if (!this.loading) return
    this.loading.textContent =
      error instanceof Error ? (error.stack ?? error.message) : String(error)
    this.loading.classList.add('is-error')
  }

  createHud(options: HUDAttach): HUD {
    return new HUD(this.container, options)
  }

  private get visible(): boolean {
    return this.screen !== null
  }

  private get engine() {
    return this.session.engine
  }

  attachSession(session: RaceSession): void {
    this.session = session
    this.hidden = new URLSearchParams(location.search).get('ui') === '0'

    this.config = {
      format: 'quick',
      driver: 0,
      livery: 0,
      difficulty: 'pro',
      laps: session.totalLaps,
      gridSlot: 0, // 0 = whatever the seeded qualifying gave you
      camera: 'chase',
      hud: true,
      glass: true,
      volume: 0.7,
      assists: true,
      quality: DEFAULT_QUALITY,
    }

    if (!this.hidden) {
      window.addEventListener('keydown', this.onKeyDown)
      this.show('title')
    }
  }

  destroy(): void {
    clearTimeout(this.loadingTimer)
    this.loading = null
    clearTimeout(this.resultsTimer)
    for (const timer of this.introTimers) clearTimeout(timer)
    window.removeEventListener('keydown', this.onKeyDown)
    this.clearPanel()
    this.screen = null
    this.hidden = true
    super.destroy()
  }

  private clearPanel(): void {
    this.activePanel?.destroy()
    this.activePanel?.container.remove()
    this.activePanel = null
  }

  update(dt: number) {
    if (
      this.visible &&
      this._attractT != null &&
      this.engine?.rig.mode === 'hero'
    ) {
      this._attractT += dt
      this.engine.rig.orbitAngle =
        ATTRACT_ANGLE + Math.sin(this._attractT * ATTRACT_RATE) * ATTRACT_SWAY
    }
  }

  /** Attract mode: the sim is frozen on a formed-up grid and the hero rig makes a slow three-quarter orbit of the player car, so the menu sits over a live render. */
  private _enterAttract() {
    const e = this.engine
    if (!e) return
    e.field.setActive(this.session.cars.map((car) => car.index))
    e.frozen = true
    this.session.paused = true
    e.hud?.setVisible?.(false)
    this.session.gridOrder.forEach((carIndex, slot) => {
      const s = e.circuit.gridSlot(slot)
      e.field.cars[carIndex].vehicle.reset({
        s: s.s,
        lateral: s.lateral,
        speed: 0,
      })
    })
    e.field.syncModels!()
    e.rig.setMode('hero')
    // Nearly head-on to the pole car (a ≈ π/2 is dead ahead of the nose), at
    // wing height, on a long lens. Framed by eye: this puts the hero car in the
    // right two thirds with the second column of the grid receding diagonally
    // away behind the menu, and leaves the left column clean for the menu.
    e.rig.orbitAngleTrim = 0.3
    e.rig.orbitAngle = ATTRACT_ANGLE
    e.rig.orbitRadius = 11.5
    e.rig.orbitHeight = 1.55
    e.rig.orbitDolly = 0.25
    // `orbitLead` shifts the subject the OPPOSITE way to what its name suggests
    // from this angle: negative pushes the car right, off the menu.
    e.rig.orbitLead = -0.28
    e.rig.orbitFov = 29
    // The rig's own drift accumulates without bound, which would rotate this
    // composition right round inside a minute. The sway below owns the angle.
    e.rig.orbitSpeed = 0
    this._attractT = 0
    e.rig.snap()
    e.rig.update(1 / 60)
    e.environment?.setStartLights?.(0)
  }

  private _leaveAttract() {
    const e = this.engine
    if (!e) return
    e.input.reset()
    e.frozen = false
    this.session.paused = false
    e.hud?.setVisible?.(this.config.hud)
    e.rig?.setMode?.(this.config.camera)
    e.audio?.resume?.()
  }

  private show(name: Screen | null): void {
    if (this.hidden) return
    const root = this.menuRoot
    this.screen = name
    this.clearPanel()
    if (!name) {
      root.classList.add('hidden')
      this._leaveAttract()
      return
    }
    root.classList.remove('hidden')
    root.classList.toggle('title', name === 'title')
    const el = document.createElement('div')
    el.className = `screen off${name === 'title' ? ' left' : ''}`
    root.appendChild(el)
    const { session, config, menuActions } = this
    const createPanel = {
      title: () => new MainMenu(el, session, config, menuActions),
      setup: () => {
        // There is no car picker: the player's seat is drawn afresh every
        // time the setup screen opens.
        config.driver = randomEntryIndex()
        return new RaceSetup(el, session, config, menuActions)
      },
      pause: () => new PauseMenu(el, session, menuActions),
      settings: () => new SettingsMenu(el, config, menuActions),
      results: () => new RaceResults(el, session, menuActions),
    }
    this.activePanel = createPanel[name]()
    requestAnimationFrame(() => {
      el.classList.remove('off')
      requestAnimationFrame(() => el.classList.add('on'))
    })
    if (name === 'title' || name === 'setup') this._enterAttract()
    else if (name === 'pause' || name === 'settings') {
      if (this.engine) {
        this.engine.frozen = true
        this.session.paused = true
      }
    }
  }

  private hide() {
    this.show(null)
  }

  private _set(group: string, value: string, el: HTMLElement): void {
    const numeric = ['livery', 'laps', 'gridSlot']
    const config = this.config as unknown as Record<
      string,
      string | number | boolean
    >
    config[group] = numeric.includes(group)
      ? parseInt(value, 10)
      : group === 'hud' || group === 'glass' || group === 'assists'
        ? value === '1'
        : value
    const container = el.closest('[data-group]')!
    for (const o of container.querySelectorAll('.opt'))
      o.classList.remove('on')
    el.classList.add('on')
    this._applyLive(group)
  }

  /** Settings that take effect immediately, without leaving the menu. */
  private _applyLive(group: string): void {
    const e = this.engine
    const c = this.config
    if (!e) return
    switch (group) {
      case 'difficulty':
        this.session.setDifficulty(c.difficulty)
        break
      case 'camera':
        e.rig?.setMode?.(c.camera)
        break
      case 'hud':
        e.hud?.setVisible?.(c.hud && !this.visible)
        break
      case 'glass':
        e.hud?.setGlass?.(c.glass)
        break
      case 'assists':
        this.session.setDifficulty(c.difficulty, c.assists)
        break
      case 'quality':
        e.setQuality(c.quality)
        break
      case 'laps':
        this.session.totalLaps = c.laps
        break
      default:
        break
    }
  }

  private _act(action: string): void {
    const s = this.session
    switch (action) {
      case 'quick':
      case 'grandPrix':
      case 'timeTrial':
        this.config.format = action
        this.show('setup')
        break
      case 'settings':
        this._settingsFrom = this.screen
        this.show('settings')
        break
      case 'back':
        this.show(this._settingsFrom === 'pause' ? 'pause' : 'title')
        break
      case 'title':
        this.show('title')
        break
      case 'setup':
        this.show('setup')
        break
      case 'resume':
        this.hide()
        break
      case 'start':
      case 'restart':
        this._startSession()
        break
      case 'next':
        s.advanceWeekend()
        this.hide()
        this._flashIntro(s.def.labelKey)
        break
      default:
        break
    }
  }

  private _startSession(): void {
    const s = this.session
    const c = this.config
    const e = this.engine
    s.totalLaps = c.laps
    e?.configureGrid(c.driver, c.livery)
    s.setDifficulty(c.difficulty, c.assists)
    if (e) {
      e.hud?.setVisible?.(c.hud)
      e.hud?.setGlass?.(c.glass)
      e.rig?.setMode?.(c.camera)
      // Hand the hero rig its own defaults back after attract mode borrowed it.
      if (e.rig) {
        e.rig.orbitSpeed = 0.22
        e.rig.orbitAngleTrim = 0.42
        e.rig.orbitRadius = 9.4
        e.rig.orbitHeight = 0.66
        e.rig.orbitDolly = 1
        e.rig.orbitLead = 0.06
        e.rig.orbitFov = 33
      }
      this._attractT = null
      e.audio?.setMasterVolume?.(c.volume)
      e.audio?.resume?.()
    }
    s.playerSlot = c.gridSlot > 0 ? c.gridSlot : null
    s.beginWeekend(c.format, { laps: c.laps, playerSlot: s.playerSlot })
    this.hide()
    this._flashIntro(s.def.labelKey)
  }

  private _flashIntro(text: string): void {
    this.menuRoot.querySelector('.intro')?.remove()
    const el = document.createElement('div')
    el.className = 'intro'
    el.innerHTML = `<div class="lab" style="letter-spacing:6px;margin-bottom:8px">${t('circuitName')}</div>
                    <div class="big">${t(text)}</div>`
    el.style.transition = 'opacity .5s ease'
    this.menuRoot.classList.remove('hidden')
    this.menuRoot.appendChild(el)
    this.scrim.style.opacity = '0'
    for (const timer of this.introTimers) clearTimeout(timer)
    this.introTimers = [
      window.setTimeout(() => {
        el.style.opacity = '0'
      }, 1900),
      window.setTimeout(() => {
        el.remove()
        this.scrim.style.opacity = ''
        if (!this.visible) this.menuRoot.classList.add('hidden')
      }, 2500),
    ]
  }

  private _key(e: KeyboardEvent): void {
    if (this.hidden || !this.engine) return
    if (
      e.code === 'Escape' ||
      (e.code === 'KeyP' && (!this.visible || this.screen === 'pause'))
    ) {
      if (e.repeat) return
      e.preventDefault()
      if (!this.visible) this.show('pause')
      else if (this.screen === 'pause') this.hide()
      else if (this.screen === 'settings') this._act('back')
      else if (this.screen === 'setup') this.show('title')
      return
    }
    if (!this.visible) {
      if (e.code === 'KeyB') {
        this.session.requestPit()
      }
      if (e.code === 'Space' && this.session.phase === 'formation')
        this.session.skipFormation()
      return
    }
    if (
      (e.code === 'Enter' || e.code === 'NumpadEnter') &&
      this.screen === 'setup'
    ) {
      e.preventDefault()
      this._act('start')
      return
    }
    const panel = this.activePanel
    if (!panel?.hasItems) return
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault()
      panel.moveFocus(e.code === 'ArrowDown' ? 1 : -1)
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault()
      panel.confirm()
    } else if (/^Digit[1-9]$/.test(e.code)) {
      const i = parseInt(e.code.slice(5), 10) - 1
      panel.confirm(i)
    }
  }

  onSessionEnd(): void {
    if (this.hidden) return
    clearTimeout(this.resultsTimer)
    this.resultsTimer = window.setTimeout(() => {
      if (this.session.phase !== 'classified' || this.visible) return
      this.show('results')
      if (this.engine) {
        this.engine.frozen = true
      }
      this.engine?.hud?.setVisible?.(false)
    }, 2600)
  }
}
