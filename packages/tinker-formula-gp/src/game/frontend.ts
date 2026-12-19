import { DEFAULT_QUALITY } from '../view/quality'
import { F_NUM, F_UI } from '../ui/hudTheme'
import { label } from '../lib/i18n'
/** The shell around the race: menus, setup and the attract-mode camera. */
import { formatLapTime } from '../ui/hud'
import { TEAMS, fullGrid } from '../car/teams'
import { WEATHER_STATES } from '../view/weather'
import { getFormulaEngine } from './types'
import type {
  ClassificationRow,
  FrontEndConfig,
  RaceControlMessage,
  RaceEngine,
  WeatherSwatchInput,
} from './types'
import { DIFFICULTIES, SESSION_DEFS, TYRES, WEEKEND_FORMATS } from './rules'
import type { RaceSession } from './session'

const ATTRACT_ANGLE = 1.3
/** Bounded sway around it: alive, but never wanders out of composition. */
const ATTRACT_SWAY = 0.085
const ATTRACT_RATE = 0.085

const CSS = `
/* The root never eats input; only a live screen does. The session-intro card
   flashes over the running game, and must not block the mouse while it does. */
#formula-frontend{position:absolute;inset:0;z-index:40;color:#f2f6fa;font-family:${F_UI};
  -webkit-font-smoothing:antialiased;overflow:hidden;user-select:none;pointer-events:none;}
#formula-frontend.hidden{display:none}
#formula-frontend .scrim{position:absolute;inset:0;
  background:radial-gradient(130% 100% at 50% 34%,rgba(5,8,14,.30) 0%,rgba(3,5,9,.88) 80%);
  backdrop-filter:blur(3px) saturate(1.2) brightness(.80);
  -webkit-backdrop-filter:blur(3px) saturate(1.2) brightness(.80);}
/* The title screen keeps the car visible on the right; everything else centres. */
#formula-frontend.title .scrim{
  background:linear-gradient(101deg,rgba(3,5,9,.95) 0%,rgba(3,5,9,.88) 30%,rgba(4,7,12,.34) 58%,
    rgba(3,5,9,.24) 76%,rgba(3,5,9,.66) 100%);
  backdrop-filter:blur(1.5px) saturate(1.3) brightness(.92);
  -webkit-backdrop-filter:blur(1.5px) saturate(1.3) brightness(.92);}
#formula-frontend .screen{position:absolute;inset:0;display:flex;flex-direction:column;
  align-items:center;justify-content:center;pointer-events:auto;
  opacity:0;transform:translateY(10px);transition:opacity .28s ease,transform .28s ease}
#formula-frontend .screen.left{align-items:flex-start;padding-left:clamp(48px,7vw,120px)}
#formula-frontend .screen.on{opacity:1;transform:none}
#formula-frontend .screen.off{pointer-events:none;display:none}

#formula-frontend .panel{position:relative;
  background:linear-gradient(180deg,rgba(17,22,31,.72),rgba(6,9,14,.86));
  border:1px solid rgba(255,255,255,.16);
  box-shadow:0 22px 60px rgba(0,0,0,.62), inset 0 1px 0 rgba(255,255,255,.10);
  backdrop-filter:blur(14px) saturate(1.3) brightness(.76);
  -webkit-backdrop-filter:blur(14px) saturate(1.3) brightness(.76);
  clip-path:polygon(0 0,calc(100% - 22px) 0,100% 22px,100% 100%,22px 100%,0 calc(100% - 22px));}
#formula-frontend .panel > .rule{position:absolute;left:0;top:0;height:3px;width:100%;
  background:linear-gradient(90deg,#c4202c 0%,rgba(196,32,44,.25) 62%,rgba(196,32,44,0) 100%)}

#formula-frontend .lab{font-size:10px;font-weight:700;letter-spacing:2.1px;
  color:rgba(223,233,243,.38);text-transform:uppercase}
#formula-frontend .num{font-family:${F_NUM};font-weight:700;font-variant-numeric:tabular-nums}

/* ── title ─────────────────────────────────────────────────────────────── */
#formula-frontend .wordmark{display:flex;align-items:flex-end;gap:14px;margin-bottom:6px;
  animation:apx-in .7s cubic-bezier(.16,1,.3,1) both}
@keyframes apx-in{from{opacity:0;transform:translateX(-26px)}to{opacity:1;transform:none}}
#formula-frontend .wordmark b{font-family:${F_NUM};font-size:104px;line-height:.84;font-weight:700;
  letter-spacing:8px;transform:skewX(-11deg);
  background:linear-gradient(180deg,#ffffff 8%,#c9d6e4 62%,#7d8fa3 100%);
  -webkit-background-clip:text;background-clip:text;color:transparent;
  filter:drop-shadow(0 6px 22px rgba(0,0,0,.7))}
#formula-frontend .wordmark i{font-family:${F_NUM};font-style:normal;font-size:104px;line-height:.84;
  font-weight:700;letter-spacing:6px;transform:skewX(-11deg);color:#ff2f3b;
  text-shadow:0 0 34px rgba(255,47,59,.55)}
#formula-frontend .tagline{font-size:11.5px;letter-spacing:6.5px;font-weight:700;
  color:rgba(223,233,243,.72);margin-bottom:30px}
#formula-frontend .speedline{height:2px;width:430px;margin-bottom:26px;
  background:linear-gradient(90deg,#ff2f3b 0%,#ffffff 34%,#33ccff 66%,rgba(51,204,255,0) 100%)}

#formula-frontend .menu{display:flex;flex-direction:column;gap:7px;width:430px;
  padding:14px 0;position:relative}
#formula-frontend .screen.left .menu:before{content:'';position:absolute;
  left:-26px;right:-40px;top:0;bottom:0;z-index:-1;
  background:linear-gradient(96deg,rgba(8,12,18,.80),rgba(8,12,18,.30) 72%,rgba(8,12,18,0));
  border-left:1px solid rgba(255,255,255,.10)}
#formula-frontend .brandbar{position:absolute;left:0;right:0;bottom:0;height:44px;
  display:flex;align-items:center;gap:22px;padding:0 clamp(48px,7vw,120px);
  background:linear-gradient(0deg,rgba(3,5,9,.92),rgba(3,5,9,0));
  font-size:9.5px;letter-spacing:2.4px;font-weight:700;color:rgba(223,233,243,.42)}
#formula-frontend .brandbar b{color:rgba(223,233,243,.8);font-weight:700}
#formula-frontend .brandbar .dot{width:4px;height:4px;background:#ff2f3b;border-radius:50%}
#formula-frontend .item{position:relative;display:flex;align-items:center;gap:14px;
  height:50px;padding:0 18px;cursor:pointer;
  background:linear-gradient(90deg,rgba(255,255,255,.055),rgba(255,255,255,.012));
  border-left:3px solid rgba(255,255,255,.14);
  clip-path:polygon(0 0,100% 0,calc(100% - 14px) 100%,0 100%);
  transition:background .16s ease,border-color .16s ease,transform .16s ease}
#formula-frontend .item .k{font-family:${F_NUM};font-size:15px;color:rgba(223,233,243,.34);width:22px}
#formula-frontend .item .t{font-size:15.5px;font-weight:700;letter-spacing:2.6px}
#formula-frontend .item .d{margin-left:auto;font-size:10px;letter-spacing:1.6px;color:rgba(223,233,243,.4)}
#formula-frontend .item:hover,#formula-frontend .item.sel{background:linear-gradient(90deg,rgba(196,32,44,.55),rgba(196,32,44,.06));
  border-left-color:#ff2f3b;transform:translateX(5px)}
#formula-frontend .item.sel .t{color:#fff}
#formula-frontend .hint{margin-top:34px;font-size:10px;letter-spacing:2.6px;color:rgba(223,233,243,.3)}

/* ── setup ─────────────────────────────────────────────────────────────── */
#formula-frontend .sheet{width:min(1180px,92vw);max-height:88vh;padding:0 0 22px}
#formula-frontend .head{display:flex;align-items:center;height:52px;padding:0 22px;
  background:linear-gradient(90deg,rgba(196,32,44,.92) 0%,rgba(120,16,26,.5) 58%,rgba(10,14,20,.16) 100%)}
#formula-frontend .head h2{font-size:17px;font-weight:700;letter-spacing:3.4px;margin:0}
#formula-frontend .head .sub{margin-left:auto;font-size:10.5px;letter-spacing:2.4px;color:rgba(255,255,255,.62)}
#formula-frontend .body{padding:22px 24px 4px;display:grid;gap:20px}
#formula-frontend .row{display:grid;grid-template-columns:150px 1fr;align-items:center;gap:18px}
#formula-frontend .row.top{align-items:start}
#formula-frontend .row.top > .lab{padding-top:9px}
#formula-frontend .opts{display:flex;flex-wrap:wrap;gap:6px}
#formula-frontend .opt{padding:8px 15px;font-size:12px;font-weight:700;letter-spacing:1.7px;cursor:pointer;
  background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.12);
  clip-path:polygon(0 0,100% 0,calc(100% - 9px) 100%,0 100%);color:rgba(233,240,248,.72);
  transition:all .14s ease}
#formula-frontend .opt:hover{background:rgba(255,255,255,.11);color:#fff}
#formula-frontend .opt.on{background:linear-gradient(90deg,rgba(51,204,255,.30),rgba(51,204,255,.10));
  border-color:#33ccff;color:#fff;box-shadow:0 0 18px rgba(51,204,255,.22)}
#formula-frontend .opt .sw{display:inline-block;width:9px;height:9px;margin-right:8px;vertical-align:-1px;
  border-radius:1px;box-shadow:0 0 7px currentColor}

#formula-frontend .cars{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;max-height:250px;overflow-y:auto;
  padding-right:4px;scrollbar-width:thin}
#formula-frontend .card{position:relative;padding:9px 10px 9px 13px;cursor:pointer;
  background:linear-gradient(90deg,rgba(255,255,255,.05),rgba(255,255,255,.012));
  border:1px solid rgba(255,255,255,.09);transition:all .14s ease;overflow:hidden}
#formula-frontend .card:before{content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--c)}
#formula-frontend .card:hover{background:rgba(255,255,255,.1)}
#formula-frontend .card.on{border-color:var(--c);background:linear-gradient(90deg,color-mix(in srgb,var(--c) 42%,transparent),rgba(255,255,255,.02));
  box-shadow:0 0 20px -6px var(--c)}
#formula-frontend .card .nm{font-size:13px;font-weight:700;letter-spacing:1.4px}
#formula-frontend .card .tm{font-size:9px;letter-spacing:1.5px;color:rgba(223,233,243,.46);margin-top:2px}
#formula-frontend .card .no{position:absolute;right:9px;top:6px;font-family:${F_NUM};font-size:22px;
  font-weight:700;color:rgba(255,255,255,.20);transform:skewX(-11deg)}

#formula-frontend .foot{display:flex;align-items:center;gap:10px;padding:16px 24px 0;margin-top:4px;
  border-top:1px solid rgba(255,255,255,.09)}
#formula-frontend .btn{padding:12px 26px;font-size:13px;font-weight:700;letter-spacing:2.6px;cursor:pointer;
  background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.16);color:#e9f0f8;
  clip-path:polygon(0 0,100% 0,calc(100% - 12px) 100%,0 100%);transition:all .15s ease}
#formula-frontend .btn:hover{background:rgba(255,255,255,.14);color:#fff}
#formula-frontend .btn.go{background:linear-gradient(90deg,#c4202c,#8a121c);border-color:#ff4a55;color:#fff;
  box-shadow:0 0 26px -6px rgba(255,60,70,.85)}
#formula-frontend .btn.go:hover{background:linear-gradient(90deg,#e12734,#a4141f)}
#formula-frontend .spacer{margin-left:auto}

/* ── results ───────────────────────────────────────────────────────────── */
#formula-frontend table{border-collapse:collapse;width:100%;font-size:13px}
#formula-frontend th{font-size:9px;letter-spacing:2px;color:rgba(223,233,243,.38);font-weight:700;
  text-align:left;padding:0 8px 8px;text-transform:uppercase}
#formula-frontend td{padding:4px 8px;border-top:1px solid rgba(255,255,255,.05)}
#formula-frontend tr.me td{background:linear-gradient(90deg,rgba(255,255,255,.17),rgba(255,255,255,.06) 55%,rgba(255,255,255,.03));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.16),inset 0 -1px 0 rgba(255,255,255,.10)}
#formula-frontend tr.me td.p{color:#fff}
#formula-frontend tr.podium td.p{color:#ffd21e}
#formula-frontend tr.gone td{color:rgba(223,233,243,.32)}
#formula-frontend th.r,#formula-frontend td.p,#formula-frontend td.t,#formula-frontend td.pts{text-align:right}
#formula-frontend td.p{font-family:${F_NUM};font-size:17px;font-weight:700;width:38px}
#formula-frontend td.t{font-family:${F_NUM};font-size:14.5px;font-variant-numeric:tabular-nums}
#formula-frontend td.pts{font-family:${F_NUM};font-size:15px;color:#22e07c;width:44px}
#formula-frontend td.c{width:5px;padding:0}
#formula-frontend td.c span{display:block;width:5px;height:19px;box-shadow:0 0 8px -1px currentColor}
#formula-frontend .scroll{max-height:66vh;overflow-y:auto;padding:0 24px 14px;
  -webkit-mask-image:linear-gradient(180deg,#000 0,#000 calc(100% - 26px),transparent 100%);
  mask-image:linear-gradient(180deg,#000 0,#000 calc(100% - 26px),transparent 100%)}
#formula-frontend .purple{color:#c264ff}
#formula-frontend .fl{display:inline-block;width:0;height:0;margin-left:6px;vertical-align:2px;
  border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:7px solid #c264ff}

/* ── pause ─────────────────────────────────────────────────────────────── */
#formula-frontend .pause{width:380px;padding:0 0 20px}
#formula-frontend .slider{display:flex;align-items:center;gap:12px}
#formula-frontend input[type=range]{-webkit-appearance:none;appearance:none;flex:1;height:4px;
  background:rgba(255,255,255,.14);outline:none}
#formula-frontend input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:16px;
  background:#33ccff;cursor:pointer;box-shadow:0 0 12px rgba(51,204,255,.7)}
#formula-frontend .val{font-family:${F_NUM};font-size:15px;width:46px;text-align:right;color:#33ccff}

/* ── session intro banner ──────────────────────────────────────────────── */
#formula-frontend .intro{position:absolute;left:0;right:0;top:34%;text-align:center;pointer-events:none}
#formula-frontend .intro .big{font-family:${F_NUM};font-size:74px;font-weight:700;letter-spacing:9px;
  transform:skewX(-11deg);text-shadow:0 8px 40px rgba(0,0,0,.85)}
`

/**
 * Colour a weather swatch from what the state actually does, not its name, so a
 * new entry in `WEATHER_STATES` gets a sensible chip for free.
 */
function weatherSwatch(w: WeatherSwatchInput): string {
  if ((w.rain ?? 0) > 0.5) return '#2f6fc8'
  if ((w.rain ?? 0) > 0.04) return '#3399ff'
  if ((w.wetness ?? 0) > 0.08) return '#22e07c'
  if ((w.cloudCoverage ?? 0) > 0.5) return '#9fb6cf'
  return '#ffd21e'
}

/**
 * The game shell: title, setup, pause, settings and results.
 *
 * It drives the engine through the documented public API only — `engine.frozen`,
 * `rig.setMode`, `hud.setVisible`, `weather.setState`, `audio.setMasterVolume` —
 * so it stays valid as those modules evolve.
 */
export class RaceFrontEnd {
  declare session: RaceSession
  declare engine: RaceEngine | null
  declare screen: string | null
  declare visible: boolean
  declare sel: number
  declare hidden: boolean
  declare forceOff: boolean
  declare forceOn: boolean
  declare headless: boolean
  declare config: FrontEndConfig
  declare _root: HTMLDivElement | null
  private resultsTimer?: number
  private introTimers: number[] = []
  declare _onKey: (e: KeyboardEvent) => void
  declare _scrim: HTMLDivElement | null
  declare _screenEl?: HTMLElement | null
  declare _attractT: number | null
  declare _settingsFrom?: string | null
  declare onMessage?: (msg: RaceControlMessage) => void

  constructor(session: RaceSession, { auto = true }: { auto?: boolean } = {}) {
    this.session = session
    this.engine = null
    this.screen = null
    this.visible = false
    this.sel = 0
    this.hidden = false

    const q =
      typeof location !== 'undefined'
        ? new URLSearchParams(location.search)
        : new URLSearchParams()
    this.forceOff = q.get('ui') === '0'
    this.forceOn = q.get('ui') === '1'
    // A capture harness drives the page headless: never let the shell into a shot.
    this.headless =
      typeof navigator !== 'undefined' && navigator.webdriver === true
    if (this.forceOff || (this.headless && !this.forceOn)) {
      this.hidden = true
    }

    this.config = {
      format: 'quick',
      driver: 0,
      livery: 0,
      circuit: 0,
      weather: 'dry',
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

    this._root = null

    this._onKey = (e) => this._key(e)
    if (auto && !this.hidden) this.mount()
  }

  // ── mounting ────────────────────────────────────────────────────────────

  mount() {
    if (this._root || typeof document === 'undefined') return
    if (!document.getElementById('formula-frontend-css')) {
      const style = document.createElement('style')
      style.id = 'formula-frontend-css'
      style.textContent = CSS
      document.head.appendChild(style)
    }
    const root = document.createElement('div')
    root.id = 'formula-frontend'
    root.innerHTML = `<div class="scrim"></div>`
    ;(document.getElementById('app') ?? document.body).appendChild(root)
    this._root = root
    this._scrim = root.querySelector('.scrim')
    window.addEventListener('keydown', this._onKey)
    this.show('title')
  }

  dispose() {
    clearTimeout(this.resultsTimer)
    for (const timer of this.introTimers) clearTimeout(timer)
    window.removeEventListener('keydown', this._onKey)
    this._root?.remove()
    this._root = null
    this._screenEl = null
    this._scrim = null
    this.visible = false
    this.hidden = true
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

  onEngineReady() {
    const eng = getFormulaEngine()
    if (!eng || this.engine) return
    this.engine = eng
    this.config.laps = this.session.totalLaps
    if (this.visible) this._enterAttract()
  }

  // ── engine control ──────────────────────────────────────────────────────

  /**
   * Attract mode: the sim is frozen on a formed-up grid and the hero rig makes a
   * slow three-quarter orbit of the player car, so the menu sits over a live
   * render rather than a still.
   */
  _enterAttract() {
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
    // `orbitLead` shifts the subject the OPPOSITE way to what its name
    // suggests from this angle: negative pushes the car right, off the menu.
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

  _leaveAttract() {
    const e = this.engine
    if (!e) return
    e.input.reset()
    e.frozen = false
    this.session.paused = false
    e.hud?.setVisible?.(this.config.hud)
    e.rig?.setMode?.(this.config.camera)
    e.audio?.resume?.()
  }

  // ── screens ─────────────────────────────────────────────────────────────

  show(name: string | null): void {
    if (this.hidden) return
    if (!this._root) this.mount()
    const root = this._root!
    this.screen = name
    this.visible = name !== null
    this.sel = 0
    this._screenEl = null
    for (const el of root.querySelectorAll('.screen')) el.remove()
    if (!name) {
      root.classList.add('hidden')
      this._leaveAttract()
      return
    }
    root.classList.remove('hidden')
    root.classList.toggle('title', name === 'title')
    const el = document.createElement('div')
    el.className = `screen off${name === 'title' ? ' left' : ''}`
    const render = (
      this as unknown as Record<string, (() => string) | undefined>
    )[`_${name}`]
    el.innerHTML = render?.call(this) ?? ''
    root.appendChild(el)
    this._screenEl = el
    requestAnimationFrame(() => {
      el.classList.remove('off')
      requestAnimationFrame(() => el.classList.add('on'))
    })
    this._wire(el)
    if (name === 'title' || name === 'setup') this._enterAttract()
    else if (name === 'pause' || name === 'settings') {
      if (this.engine) {
        this.engine.frozen = true
        this.session.paused = true
      }
    }
  }

  hide() {
    this.show(null)
  }

  // ── title ───────────────────────────────────────────────────────────────

  _title() {
    const c = this.session.circuit
    const items = [
      ['1', 'QUICK RACE', `${this.config.laps} ${label('LAPS')}`, 'quick'],
      ['2', 'RACE WEEKEND', 'FP · Q1 Q2 Q3 · GP', 'grandPrix'],
      ['3', 'TIME TRIAL', 'SOLO', 'timeTrial'],
      ['4', 'SETTINGS', '', 'settings'],
    ]
    return `
      <div class="wordmark"><b>FORMULA</b><i>GP</i></div>
      <div class="tagline">${label('FORMULA RACING SIMULATOR')}</div>
      <div class="speedline"></div>
      <div class="menu">
        ${items
          .map(
            ([k, t, d, act], i) => `
          <div class="item${i === 0 ? ' sel' : ''}" data-act="${act}" data-i="${i}">
            <span class="k num">${k}</span><span class="t">${label(t)}</span><span class="d">${label(d)}</span>
          </div>`,
          )
          .join('')}
      </div>
      <div class="hint">${label('↑ ↓ SELECT · ENTER CONFIRM · ESC BACK')}</div>
      <div class="brandbar">
        <span class="dot"></span><b>${label('FORMULA INTERNATIONAL')}</b>
        <span>${(c.length / 1000).toFixed(3)} KM</span>
        <span>${c.drsZones.length} ${label('DRS ZONES')}</span>
        <span>${this.session.cars.length} ${label('CARS')} · ${TEAMS.length} ${label('TEAMS')}</span>
        <span style="margin-left:auto">${label('THREE.JS · PROCEDURAL · 60 FPS')}</span>
      </div>`
  }

  // ── setup ───────────────────────────────────────────────────────────────

  _setup() {
    const c = this.config
    const grid = fullGrid()
    const opt = (
      v: string | number,
      caption: string,
      on: boolean,
      extra = '',
    ) =>
      `<div class="opt${on ? ' on' : ''}" ${extra} data-set="${v}">${label(caption)}</div>`

    return `
      <div class="panel sheet">
        <div class="rule"></div>
        <div class="head"><h2>${label('RACE SETUP')}</h2>
          <div class="sub">${label(WEEKEND_FORMATS[c.format]?.label ?? 'QUICK RACE')}</div></div>
        <div class="body">
          <div class="row top"><div class="lab">${label('DRIVER & CAR')}</div>
            <div class="cars" data-group="driver">
              ${grid
                .map(
                  (g) => `
                <div class="card${g.index === c.driver ? ' on' : ''}" style="--c:${g.team.primary}" data-set="${g.index}">
                  <div class="nm">${g.driver.code}</div>
                  <div class="tm">${g.team.short} · ${g.team.name.toUpperCase()}</div>
                  <div class="no num">${g.driver.number}</div>
                </div>`,
                )
                .join('')}
            </div></div>

          <div class="row"><div class="lab">${label('LIVERY')}</div>
            <div class="opts" data-group="livery">
              ${['WORKS', 'HERITAGE', 'SPECIAL'].map((l, i) => opt(i, l, i === c.livery)).join('')}
            </div></div>

          <div class="row"><div class="lab">${label('CIRCUIT')}</div>
            <div class="opts" data-group="circuit">
              ${opt(0, 'FORMULA INTERNATIONAL', true)}
              <div class="opt" style="opacity:.35;cursor:default">${(this.session.circuit.length / 1000).toFixed(3)} KM · ${this.session.circuit.corners?.length ?? 16} ${label('CORNERS')} · ${this.session.circuit.drsZones.length} DRS</div>
            </div></div>

          <div class="row"><div class="lab">${label('WEATHER')}</div>
            <div class="opts" data-group="weather">
              ${Object.entries(WEATHER_STATES)
                .map(([k, w]) =>
                  opt(
                    k,
                    `<span class="sw" style="color:${weatherSwatch(w)};background:currentColor"></span>${label(w.label ?? k.toUpperCase())}`,
                    k === c.weather,
                  ),
                )
                .join('')}
            </div></div>

          <div class="row"><div class="lab">${label('DIFFICULTY')}</div>
            <div class="opts" data-group="difficulty">
              ${Object.entries(DIFFICULTIES)
                .map(([k, d]) => opt(k, d.label, k === c.difficulty))
                .join('')}
            </div></div>

          <div class="row"><div class="lab">${label('RACE DISTANCE')}</div>
            <div class="opts" data-group="laps">
              ${[5, 10, 15, 24, 36, 50].map((n) => opt(n, `${n} ${label('LAPS')}`, n === c.laps)).join('')}
            </div></div>

          <div class="row"><div class="lab">${label('STARTING GRID')}</div>
            <div class="opts" data-group="gridSlot">
              ${(
                [
                  [0, 'AS QUALIFIED'],
                  [1, 'POLE'],
                  [5, 'P5'],
                  [10, 'P10'],
                  [16, 'P16'],
                  [20, label('lastGrid')],
                ] as Array<[number, string]>
              )
                .map(([v, l]) => opt(v, l, v === c.gridSlot))
                .join('')}
            </div></div>
        </div>
        <div class="foot">
          <div class="btn" data-act="title">${label('BACK')}</div>
          <div class="spacer"></div>
          <div class="lab" style="margin-right:14px">${label('ENTER TO START')}</div>
          <div class="btn go" data-act="start">${label('ENTER SESSION')}</div>
        </div>
      </div>`
  }

  // ── pause ───────────────────────────────────────────────────────────────

  _pause() {
    const s = this.session
    const snap = s.snapshot()
    const st = s.state[s.playerIndex]
    const me = snap.standings.find((x) => x.index === s.playerIndex)
    const items = [
      ['RESUME', 'resume'],
      ['SETTINGS', 'settings'],
      ['RESTART SESSION', 'restart'],
      ['QUIT TO TITLE', 'title'],
    ]
    const tyre = TYRES[st.compound] ?? TYRES.medium
    const laps = Math.max(1, s.totalLaps)
    // Laps of fuel in hand. This uses the burn rate race control actually
    // calibrated (`_fuelPerLap`, which carries a 0.8-lap reserve) rather than the
    // flat `103 / laps` the HUD assumes, so the number is the truth.
    const perLap = s._fuelPerLap || 103 / laps
    const margin = st.fuel / perLap - (laps - snap.lapsDone)
    const row = (caption: string, value: string, colour?: string) => `
      <div class="row" style="grid-template-columns:1fr auto">
        <div class="lab">${label(caption)}</div>
        <div class="num" style="font-size:21px${colour ? `;color:${colour}` : ''}">${value}</div>
      </div>`
    const outstanding = Math.max(0, st.penalty - st.penaltyServed)
    return `
      <div class="panel pause">
        <div class="rule"></div>
        <div class="head"><h2>${label('PAUSED')}</h2><div class="sub">${label(snap.sessionLabel)}</div></div>
        <div class="body" style="gap:9px;padding:18px 20px 6px">
          ${row('POSITION', `P${me?.position ?? 1}`)}
          ${row('LAP', `${snap.lap} / ${snap.totalLaps}`)}
          ${row(
            'INTERVAL',
            me && me.position > 1 && isFinite(me.interval as number)
              ? `+${(me.interval as number).toFixed(3)}`
              : '—',
          )}
          ${row('BEST LAP', snap.bestLapText)}
          ${row(
            'TYRES',
            `<span style="color:${tyre.colour}">${label(tyre.label === 'MEDIUM' ? 'mediumTyre' : tyre.label)}</span>` +
              `<span style="color:rgba(223,233,243,.5);font-size:14px"> ${st.tyreAge}L` +
              ` · ${Math.round(st.tyreLife * 100)}%</span>`,
          )}
          ${row(
            'FUEL',
            `${st.fuel.toFixed(1)}<span style="font-size:12px;color:rgba(223,233,243,.5)">kg</span>` +
              `<span style="font-size:14px;color:${margin >= 0 ? '#22e07c' : '#ff2d37'}">` +
              ` ${margin >= 0 ? '+' : ''}${margin.toFixed(2)}L</span>`,
          )}
          ${outstanding > 0 ? row('PENALTY', `+${outstanding.toFixed(0)}s`, '#ff9a17') : ''}
          ${st.warnings > 0 ? row('TRACK LIMITS', `${st.warnings} / 3`, '#ff9a17') : ''}
          <div class="menu" style="width:auto;margin-top:10px">
            ${items.map(([t, act], i) => `<div class="item${i === 0 ? ' sel' : ''}" data-act="${act}" data-i="${i}"><span class="t">${label(t)}</span></div>`).join('')}
          </div>
        </div>
      </div>`
  }

  // ── settings ────────────────────────────────────────────────────────────

  _settings() {
    const c = this.config
    const opt = (v: string | number, caption: string, on: boolean) =>
      `<div class="opt${on ? ' on' : ''}" data-set="${v}">${label(caption)}</div>`
    return `
      <div class="panel sheet" style="width:min(760px,90vw)">
        <div class="rule"></div>
        <div class="head"><h2>${label('SETTINGS')}</h2><div class="sub">FORMULA GP</div></div>
        <div class="body">
          <div class="row"><div class="lab">${label('CAMERA')}</div><div class="opts" data-group="camera">
            ${['chase', 'cockpit', 'halo', 'bumper', 'tv', 'hero', 'wide'].map((m) => opt(m, m.toUpperCase(), m === c.camera)).join('')}
          </div></div>
          <div class="row"><div class="lab">${label('QUALITY')}</div><div class="opts" data-group="quality">
            ${['low', 'medium', 'high', 'ultra'].map((q) => opt(q, q.toUpperCase(), c.quality === q)).join('')}
          </div></div>
          <div class="row"><div class="lab">${label('HUD')}</div><div class="opts" data-group="hud">
            ${opt('1', 'BROADCAST', c.hud)}${opt('0', 'OFF', !c.hud)}
          </div></div>
          <div class="row"><div class="lab">${label('FROSTED GLASS')}</div><div class="opts" data-group="glass">
            ${opt('1', 'ON', c.glass)}${opt('0', 'OFF', !c.glass)}
          </div></div>
          <div class="row"><div class="lab">${label('DRIVING AIDS')}</div><div class="opts" data-group="assists">
            ${opt('1', 'ON', c.assists)}${opt('0', 'OFF', !c.assists)}
          </div></div>
          <div class="row"><div class="lab">${label('DIFFICULTY')}</div><div class="opts" data-group="difficulty">
            ${Object.entries(DIFFICULTIES)
              .map(([k, d]) => opt(k, d.label, k === c.difficulty))
              .join('')}
          </div></div>
          <div class="row"><div class="lab">${label('VOLUME')}</div>
            <div class="slider"><input type="range" min="0" max="100" value="${Math.round(c.volume * 100)}" data-slider="volume">
              <div class="val num">${Math.round(c.volume * 100)}</div></div></div>
        </div>
        <div class="foot"><div class="btn" data-act="back">${label('BACK')}</div></div>
      </div>`
  }

  // ── results ─────────────────────────────────────────────────────────────

  _results() {
    const s = this.session
    const rows = s.classification ?? s.classify()
    const race = s.sessionType === 'race'
    const nextType = s.nextSessionType
    const fl = s.fastestLap
    return `
      <div class="panel sheet" style="width:min(1020px,92vw)">
        <div class="rule"></div>
        <div class="head"><h2>${label(s.def.label)} — ${label('CLASSIFICATION')}</h2>
          <div class="sub">${label('FORMULA INTERNATIONAL')}${race ? ` · ${s.totalLaps} ${label('LAPS')}` : ''}</div></div>
        <div class="scroll" style="padding-top:16px">
          <table>
            <thead><tr><th></th><th class="r">${label('POS')}</th><th>${label('DRIVER')}</th><th>${label('TEAM')}</th>
              <th class="r">${label(race ? 'TIME / GAP' : 'BEST LAP')}</th>
              <th class="r">${label(race ? 'BEST LAP' : 'GAP')}</th>
              <th class="r">${label(race ? 'STOPS' : 'LAPS')}</th><th class="r">${label('PTS')}</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr class="${r.index === s.playerIndex ? 'me' : ''}${r.retired || r.out ? ' gone' : ''}${!r.retired && r.position! <= 3 ? ' podium' : ''}">
                  <td class="c"><span style="background:${r.colour};color:${r.colour}"></span></td>
                  <td class="p">${r.retired ? '—' : r.position}</td>
                  <td style="font-weight:700;letter-spacing:1.2px">${r.code}<span style="color:rgba(223,233,243,.42);font-weight:600;letter-spacing:.6px"> ${r.name}</span>${r.penalty ? `<span style="color:#ff9a17;font-size:10px;letter-spacing:1.4px"> +${r.penalty}s</span>` : ''}</td>
                  <td style="color:rgba(223,233,243,.55);font-size:11px;letter-spacing:1.1px">${r.team.toUpperCase()}</td>
                  <td class="t">${r.timeText}</td>
                  <td class="t ${fl && fl.index === r.index ? 'purple' : ''}">${race ? r.bestText : r.position! === 1 ? '—' : isFinite(r.gap!) ? `+${r.gap!.toFixed(3)}` : '—'}${fl && fl.index === r.index ? '<span class="fl"></span>' : ''}</td>
                  <td class="t">${race ? r.stops : r.laps}</td>
                  <td class="pts">${r.points || ''}</td>
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <div class="foot">
          <div class="btn" data-act="title">${label('MAIN MENU')}</div>
          <div class="spacer"></div>
          ${fl ? `<div class="lab" style="margin-right:16px">${label('FASTEST LAP')} <span class="num purple" style="font-size:15px">${formatLapTime(fl.time)}</span> ${fl.code}</div>` : ''}
          ${
            nextType
              ? `<div class="btn go" data-act="next">${label('CONTINUE TO')} ${SESSION_DEFS[nextType].short}</div>`
              : `<div class="btn go" data-act="setup">${label('NEW SESSION')}</div>`
          }
        </div>
      </div>`
  }

  // ── interaction ─────────────────────────────────────────────────────────

  _wire(el: HTMLElement): void {
    el.addEventListener('click', (ev: MouseEvent) => {
      const target = ev.target as Element
      const opt = target.closest('[data-set]') as HTMLElement | null
      if (opt) {
        const group = (opt.closest('[data-group]') as HTMLElement | null)
          ?.dataset.group
        if (group) {
          this._set(group, opt.dataset.set!, opt)
          return
        }
      }
      const act = target.closest('[data-act]') as HTMLElement | null
      if (act) this._act(act.dataset.act!)
    })
    el.addEventListener('mousemove', (ev: MouseEvent) => {
      const item = (ev.target as Element).closest('.item') as HTMLElement | null
      if (!item) return
      for (const i of el.querySelectorAll<HTMLElement>('.item'))
        i.classList.remove('sel')
      item.classList.add('sel')
      this.sel = parseInt(item.dataset.i ?? '0', 10)
    })
    const slider = el.querySelector<HTMLInputElement>('[data-slider]')
    if (slider) {
      slider.addEventListener('input', () => {
        this.config.volume = Number(slider.value) / 100
        slider.parentElement!.querySelector<HTMLElement>('.val')!.textContent =
          slider.value
        this.engine?.audio?.setMasterVolume?.(this.config.volume)
      })
    }
  }

  _set(group: string, value: string, el: HTMLElement): void {
    const numeric = ['driver', 'livery', 'circuit', 'laps', 'gridSlot']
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
    for (const o of container.querySelectorAll('.opt,.card'))
      o.classList.remove('on')
    el.classList.add('on')
    this._applyLive(group)
  }

  /** Settings that take effect immediately, without leaving the menu. */
  _applyLive(group: string): void {
    const e = this.engine
    const c = this.config
    if (!e) return
    switch (group) {
      case 'weather':
        e.weather?.setState?.(c.weather, { immediate: false })
        break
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

  _act(action: string): void {
    const s = this.session
    switch (action) {
      case 'quick':
        this.config.format = 'quick'
        this.show('setup')
        break
      case 'grandPrix':
        this.config.format = 'grandPrix'
        this.show('setup')
        break
      case 'timeTrial':
        this.config.format = 'timeTrial'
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
      case 'start':
        this._startSession()
        break
      case 'resume':
        this.hide()
        break
      case 'restart':
        this._startSession()
        break
      case 'next':
        s.advanceWeekend()
        this.hide()
        this._flashIntro(s.def.label)
        break
      default:
        break
    }
  }

  _startSession(): void {
    const s = this.session
    const c = this.config
    const e = this.engine
    s.totalLaps = c.laps
    e?.configureGrid(c.driver, c.livery)
    s.setDifficulty(c.difficulty, c.assists)
    if (e) {
      e.weather?.setState?.(c.weather, { immediate: true })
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
    this._flashIntro(s.def.label)
  }

  /** A short broadcast-style session title card. */
  _flashIntro(text: string): void {
    if (!this._root) return
    this._root.querySelector('.intro')?.remove()
    const el = document.createElement('div')
    el.className = 'intro'
    el.innerHTML = `<div class="lab" style="letter-spacing:6px;margin-bottom:8px">${label('FORMULA INTERNATIONAL')}</div>
                    <div class="big">${label(text)}</div>`
    el.style.transition = 'opacity .5s ease'
    this._root!.classList.remove('hidden')
    this._root!.appendChild(el)
    this._scrim!.style.opacity = '0'
    for (const timer of this.introTimers) clearTimeout(timer)
    this.introTimers = [
      window.setTimeout(() => {
        el.style.opacity = '0'
      }, 1900),
      window.setTimeout(() => {
        el.remove()
        this._scrim!.style.opacity = ''
        if (!this.visible) this._root!.classList.add('hidden')
      }, 2500),
    ]
  }

  _key(e: KeyboardEvent): void {
    if (this.hidden || !this.engine) return
    const items: HTMLElement[] =
      this.visible && this._screenEl
        ? Array.from(this._screenEl.querySelectorAll<HTMLElement>('.item'))
        : []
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
      // In-game shortcuts owned by the shell.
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
    if (!items.length) return
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault()
      this.sel =
        (this.sel + (e.code === 'ArrowDown' ? 1 : items.length - 1)) %
        items.length
      items.forEach((it, i) => it.classList.toggle('sel', i === this.sel))
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault()
      items[this.sel]?.click()
    } else if (/^Digit[1-9]$/.test(e.code)) {
      const i = parseInt(e.code.slice(5), 10) - 1
      items[i]?.click()
    }
  }

  // ── session hooks ───────────────────────────────────────────────────────

  onSessionEnd(_classification?: ClassificationRow[] | null): void {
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
