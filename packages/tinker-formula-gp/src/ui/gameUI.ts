import { Circuit } from 'tinker-share/scenes/track/circuit'
import { fullGrid } from '../game/car/teams'
import { TRACKS } from 'tinker-share/scenes/track'
import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'
import { carPaintId } from '../game/rules'
import { loadPrefs, savePrefs } from '../lib/storage'
import { DEFAULT_WEATHER_ID, isWeatherId } from '../game/rendering/weather'
import type { RaceSession } from '../game/session'
import type { FrontEndConfig } from '../game/types'
import { HUD } from './hud'
import type { HUDAttach } from './hud/types'
import { MainMenu, wordmark } from './mainMenu'
import type { MenuActions, MenuPanel } from './menuPanel'
import { PauseMenu } from './pauseMenu'
import { RaceResults } from './raceResults'
import { CarSelect } from './carSelect'
import { SettingsMenu } from './settingsMenu'
import { TrackSelect } from './trackSelect'

type Screen = 'title' | 'tracks' | 'cars' | 'pause' | 'settings' | 'results'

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
      savePrefs(this.config)
      this.engine?.audio?.setMasterVolume?.(volume)
    },
  }
  private menuCircuit!: Circuit
  private createRace!: (config: FrontEndConfig) => Promise<void>
  private showPreview!: (visible: boolean, showCar?: boolean) => void
  private _settingsFrom: Screen | null = null

  private loading: HTMLDivElement | null = null
  private loadingTimer?: number
  private loadingPhase?: { message: string; start: number }
  private starting = false

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div id="formula-frontend" class="hidden">
        <div class="scrim"></div>
      </div>
    `)
    this.menuRoot = this.find('#formula-frontend').get(0) as HTMLDivElement
    this.scrim = this.find('.scrim').get(0) as HTMLDivElement
  }

  async showLoading(message?: string): Promise<void> {
    clearTimeout(this.loadingTimer)
    this.finishLoadingStep()
    this.loading?.remove()
    this.container.insertAdjacentHTML(
      'beforeend',
      `
      <div id="formula-loading" class="formula-loading${message ? ' formula-loading-race' : ''}">
        ${wordmark}
        ${
          message
            ? `
          <div class="formula-loading-track" aria-hidden="true"></div>
          <div class="formula-loading-message" role="status"></div>
          <div class="formula-loading-progress" aria-hidden="true"></div>
        `
            : ''
        }
      </div>
    `,
    )
    this.loading = this.find('#formula-loading').get(0) as HTMLDivElement
    if (message) await this.loadingStep(message)
    else await this.paintLoading()
  }

  async loadingStep(message: string): Promise<void> {
    const label = this.loading?.querySelector('.formula-loading-message')
    if (!label) return
    this.finishLoadingStep()
    label.textContent = t(message)
    const progress = this.loading?.querySelector('.formula-loading-progress')
    if (progress) progress.textContent = ''
    await this.paintLoading()
    if (!label.isConnected) return
    const { startTime } = performance.mark(`formula:load:${message}`)
    this.loadingPhase = { message, start: startTime }
  }

  loadingProgress(completed: number, total: number): void {
    if (this.loadingPhase?.message !== 'loadingTextures') return
    const progress = this.loading?.querySelector('.formula-loading-progress')
    if (progress)
      progress.textContent = t('loadingTextureCount', { completed, total })
  }

  private finishLoadingStep(): void {
    if (!this.loadingPhase) return
    const { message, start } = this.loadingPhase
    this.loadingPhase = undefined
    performance.measure(`formula:load:${message}`, {
      start,
      end: performance.now(),
    })
  }

  private async paintLoading(): Promise<void> {
    // Let the browser paint the overlay before starting synchronous work.
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  }

  hideLoading(): void {
    this.finishLoadingStep()
    const overlay = this.loading
    if (!overlay) return
    overlay.classList.add('is-loaded')
    this.loadingTimer = window.setTimeout(() => {
      overlay.remove()
      this.loading = null
    }, 550)
  }

  showLoadError(error: unknown): void {
    this.finishLoadingStep()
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
    return this.session?.engine
  }

  attachSession(session: RaceSession): void {
    this.session = session
  }

  openMenu(
    circuit: Circuit,
    laps: number,
    createRace: (config: FrontEndConfig) => Promise<void>,
    showPreview: (visible: boolean, showCar?: boolean) => void,
  ): void {
    this.menuCircuit = circuit
    this.createRace = createRace
    this.showPreview = showPreview
    this.hidden = false
    this.config = {
      sessionType: 'race',
      ...loadPrefs(laps),
    }
    if (this.config.trackId !== this.menuCircuit.id) {
      const next = new Circuit({ trackId: this.config.trackId })
      next.prepareLayout()
      this.menuCircuit = next
    }

    window.addEventListener('keydown', this.onKeyDown)
    this.show('title')
  }

  destroy(): void {
    this.finishLoadingStep()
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

  private resumeRace(): void {
    const engine = this.engine
    if (!engine) return
    engine.input.reset()
    engine.frozen = false
    this.session.paused = false
    engine.hud?.setVisible?.(this.config.hud)
    void engine.audio?.resume?.()
    this.showPreview(false)
  }

  private show(name: Screen | null): void {
    if (this.hidden) return
    const root = this.menuRoot
    this.screen = name
    this.clearPanel()
    if (!name) {
      root.classList.add('hidden')
      this.resumeRace()
      return
    }
    root.classList.remove('hidden')
    root.classList.toggle('title', name === 'title')
    const el = document.createElement('div')
    el.className = `screen off${name === 'title' ? ' left' : ''}`
    root.appendChild(el)
    const { session, config, menuActions } = this
    const createPanel = {
      title: () => new MainMenu(el, this.menuCircuit, config, menuActions),
      tracks: () => new TrackSelect(el, config, menuActions),
      cars: () => new CarSelect(el, config, menuActions),
      pause: () => new PauseMenu(el, session, menuActions),
      settings: () => new SettingsMenu(el, config, menuActions),
      results: () => new RaceResults(el, session, menuActions),
    }
    this.activePanel = createPanel[name]()
    requestAnimationFrame(() => {
      el.classList.remove('off')
      requestAnimationFrame(() => el.classList.add('on'))
    })
    if (name === 'title' || name === 'tracks' || name === 'cars') {
      this.engine?.hud?.setVisible?.(false)
      this.showPreview(true, name === 'title')
    }
    if (this.engine && name !== 'results') {
      this.engine.frozen = true
      this.session.paused = true
      this.engine.audio?.suspend?.()
    }
  }

  private hide() {
    this.show(null)
  }

  private _set(group: string, value: string, el: HTMLElement): void {
    const numeric = ['driver', 'livery', 'palette', 'laps', 'gridSlot']
    const config = this.config as unknown as Record<
      string,
      string | number | boolean
    >
    config[group] = numeric.includes(group)
      ? parseInt(value, 10)
      : group === 'hud'
        ? value === '1'
        : value
    const container = el.closest('[data-group]')!
    for (const o of container.querySelectorAll('.opt')) o.classList.remove('on')
    el.classList.add('on')
    savePrefs(this.config)
    if (this.activePanel instanceof CarSelect) this.activePanel.update()
    this._applyLive(group)
  }

  private _applyLive(group: string): void {
    const e = this.engine
    const c = this.config
    if (group === 'trackId') {
      const idx = Math.max(
        0,
        TRACKS.findIndex((tr) => tr.id === c.trackId),
      )
      const next = new Circuit({ track: TRACKS[idx] })
      next.prepareLayout()
      this.menuCircuit = next
      if (this.activePanel instanceof TrackSelect) {
        this.activePanel.showTrack(idx)
      }
      return
    }
    if (!e) return
    switch (group) {
      case 'hud':
        e.hud?.setVisible?.(c.hud && !this.visible)
        break
      case 'antiAliasing':
        e.setAntiAliasing(c.antiAliasing)
        break
      case 'quality':
        e.setQuality(c.quality)
        break
      case 'weather':
        e.setWeather(isWeatherId(c.weather) ? c.weather : DEFAULT_WEATHER_ID)
        break
      case 'laps':
        this.session.totalLaps = c.laps
        break
      default:
        break
    }
  }

  private _act(action: string): void {
    if (this.starting) return
    switch (action) {
      case 'quick':
      case 'timeTrial':
        this.config.sessionType = action === 'quick' ? 'race' : 'timeTrial'
        this.show('cars')
        break
      case 'tracks':
        this.show('tracks')
        break
      case 'prevTrack':
        this._cycleTrack(-1)
        break
      case 'nextTrack':
        this._cycleTrack(1)
        break
      case 'prevCar':
        this._cycleCar(-1)
        break
      case 'nextCar':
        this._cycleCar(1)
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
      case 'cars':
        this.show('cars')
        break
      case 'resume':
        this.hide()
        break
      case 'start':
      case 'restart':
        void this._startSession()
        break
      default:
        break
    }
  }

  private _cycleCar(delta: number): void {
    const grid = fullGrid()
    const modelDrivers = [...new Set(grid.map(({ team }) => team.model))].map(
      (model) => grid.findIndex(({ team }) => team.model === model),
    )
    const cur = Math.max(
      0,
      modelDrivers.findIndex(
        (idx) => grid[idx].team.model === grid[this.config.driver].team.model,
      ),
    )
    const next = (((cur + delta) % modelDrivers.length) + modelDrivers.length) % modelDrivers.length
    this.config.driver = modelDrivers[next]
    savePrefs(this.config)
    if (this.activePanel instanceof CarSelect) this.activePanel.update()
  }

  private _cycleTrack(delta: number): void {
    const n = TRACKS.length
    const cur = Math.max(
      0,
      TRACKS.findIndex((tr) => tr.id === this.config.trackId),
    )
    const idx = (((cur + delta) % n) + n) % n
    this.config.trackId = TRACKS[idx].id
    savePrefs(this.config)
    this._applyLive('trackId')
  }

  private async _startSession(): Promise<void> {
    const c = this.config
    this.starting = true
    try {
      const engine = this.engine
      if (!engine || engine.circuit.id !== c.trackId) {
        await this.showLoading('loadingRaceCode')
        await this.createRace(c)
        this.hideLoading()
      } else {
        await this.showLoading('loadingGrid')
        await engine.configureGrid(c.driver, carPaintId(c.livery, c.palette))
        engine.setWeather(
          isWeatherId(c.weather) ? c.weather : DEFAULT_WEATHER_ID,
        )
        await this.loadingStep('loadingSession')
        this.session.beginConfiguredSession(c)
        // The car was just restaged on the grid: cut the camera there and render
        // one fresh frame before revealing the canvas so the old race frame never flashes.
        engine.prepareSessionFrame()
        this.hideLoading()
      }
      this.hide()
      this._flashIntro(this.session.def.labelKey)
    } catch (error) {
      this.showLoadError(error)
      console.error(error)
    } finally {
      this.starting = false
    }
  }

  private _flashIntro(text: string): void {
    this.menuRoot.querySelector('.intro')?.remove()
    const el = document.createElement('div')
    el.className = 'intro'
    el.innerHTML = `<div class="lab" style="letter-spacing:6px;margin-bottom:8px">${t(this.menuCircuit.nameKey)}</div>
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
    if (this.starting || this.hidden) return
    if (
      e.code === 'Escape' ||
      (e.code === 'KeyP' && (!this.visible || this.screen === 'pause'))
    ) {
      if (e.repeat) return
      e.preventDefault()
      if (!this.visible && this.engine) this.show('pause')
      else if (this.screen === 'pause') this.hide()
      else if (this.screen === 'settings') this._act('back')
      else if (this.screen === 'tracks') this.show('cars')
      else if (this.screen === 'cars') this.show('title')
      return
    }
    if (!this.visible) {
      if (!this.engine) return
      if (e.code === 'Space' && this.session.phase === 'formation')
        this.session.skipFormation()
      return
    }
    if (this.screen === 'tracks' || this.screen === 'cars') {
      if (e.code === 'ArrowLeft') {
        e.preventDefault()
        if (this.screen === 'tracks') this._cycleTrack(-1)
        else this._cycleCar(-1)
        return
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault()
        if (this.screen === 'tracks') this._cycleTrack(1)
        else this._cycleCar(1)
        return
      }
    }
    if (
      (e.code === 'Enter' || e.code === 'NumpadEnter') &&
      this.screen === 'tracks'
    ) {
      e.preventDefault()
      this._act('start')
      return
    }
    if (
      (e.code === 'Enter' || e.code === 'NumpadEnter') &&
      this.screen === 'cars'
    ) {
      e.preventDefault()
      this._act('tracks')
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
        this.engine.audio?.suspend?.()
      }
      this.engine?.hud?.setVisible?.(false)
    }, 2600)
  }
}
