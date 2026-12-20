import { t, tf } from 'tinker-share/lib/i18n'
/** Race control — the authoritative session state for one weekend. */
import * as THREE from 'three'
import { formatLapTime, formatGap } from '../ui/hud'
import type { CarDot } from '../ui/hudTypes'
import { type TyreCompound } from 'tinker-share/models/vehicles/formula1'
import { makeRng, hashSeed, type Rng } from 'tinker-share/textures/share/noise'
import { laneOffset } from '../track/circuit'
import { clamp, lerp } from 'tinker-share/lib/math'
import { getFormulaEngine } from './types'
import type {
  BeginSessionOptions,
  ClassificationRow,
  FastestLap,
  FormationState,
  Incident,
  InstancedMarshalMesh,
  MarshalBinding,
  OpponentField,
  RaceCar,
  RaceCarAi,
  RaceCarState,
  RaceCircuit,
  RaceCircuitDrsZone,
  RaceControlMessage,
  RaceEngine,
  RaceEnvironment,
  RaceSessionOptions,
  RaceSnapshot,
  RaceVehicle,
  ReferenceLap,
  SafetyCarState,
  SessionDef,
  StrategyPlan,
  StrategyStop,
  VscState,
  WeatherLike,
} from './types'
import {
  DIFFICULTIES,
  DRS_WINDOW,
  DRY_COMPOUNDS,
  FASTEST_LAP_POINT,
  FLAG_CELL,
  PIT_SPEED_LIMIT,
  POINTS,
  SC_GAP,
  SC_SPEED,
  SESSION_DEFS,
  TELEPORT_M,
  TRACE_DT,
  TRACE_N,
  TRACK_LIMIT_HOLD,
  TRACK_LIMIT_MARGIN,
  TYRES,
  VSC_PACE,
  WEEKEND_FORMATS,
  formatClock,
  formatDelta,
  formatRaceTime,
  forwardDelta,
  wrapDelta,
} from './rules'
import { RaceFrontEnd } from './frontend'

const _v = new THREE.Vector3()

const _q = new THREE.Quaternion()

const _m = new THREE.Matrix4()

const _up = new THREE.Vector3(0, 1, 0)

export class RaceSession {
  declare circuit: RaceCircuit
  declare cars: RaceCar[]
  declare totalLaps: number
  declare playerIndex: number
  declare field: OpponentField | null
  declare environment: RaceEnvironment | null
  declare weather: WeatherLike | null
  declare engine: RaceEngine | null
  declare difficulty: string
  declare rng: Rng

  declare time: number
  declare sessionTime: number
  declare phase: string
  declare flag: string
  declare countdown: number
  declare lights: number
  declare banner: string | null
  declare drsEnabled: boolean
  declare bestLapOverall: number
  declare bestSectors: number[]
  declare fastestLap: FastestLap | null
  declare classification: ClassificationRow[] | null
  declare raceStart: number
  declare leaderFinishTime: number

  declare format: string
  declare weekend: string[]
  declare weekendIndex: number
  declare sessionType: string
  declare def: SessionDef
  declare sessionRemaining: number
  declare eliminated: Set<number>
  declare gridOrder: number[]
  declare gridTimes?: number[]
  declare playerSlot?: number | null
  declare qualifyingResult?: ClassificationRow[] | null
  declare championship?: Map<number, number>

  declare safetyCar: SafetyCarState
  declare vsc: VscState
  declare sectorFlags: string[]
  declare incidents: Incident[]

  declare messages: RaceControlMessage[]
  declare _marshals: MarshalBinding | null
  declare _bound: boolean
  declare _timingPoints: number[]
  declare paused?: boolean

  declare state: RaceCarState[]
  declare standings: RaceCarState[]

  declare uiMode: boolean | 'auto'
  declare frontEnd: RaceFrontEnd | null

  declare _ref?: ReferenceLap | null
  declare _lightHold?: number
  declare _lightsT?: number
  declare _formation?: FormationState
  declare formationLaps?: number
  declare _gridTimer?: number
  declare _lastShot?: string | null
  declare _chequeredHold?: number
  declare _prePhase?: string
  declare _redTimer?: number
  declare _fuelPerLap?: number
  declare _fuelBurnRate?: number
  declare _fuelKgPerUnit?: number

  constructor({
    circuit,
    cars,
    totalLaps = 12,
    playerIndex = 0,
    field = null,
    environment = null,
    weather = null,
    engine = null,
    sessionType = 'race',
    format = 'quick',
    difficulty = 'pro',
    ui = 'auto',
    seed = 7,
  }: RaceSessionOptions) {
    this.circuit = circuit
    this.cars = cars
    this.totalLaps = totalLaps
    this.playerIndex = playerIndex
    this.field = field
    this.environment = environment
    this.weather = weather
    this.engine = engine
    this.difficulty = difficulty
    this.rng = makeRng(hashSeed(`race:${seed}`))

    this.time = 0 // session clock, seconds since update() began
    this.sessionTime = 0 // clock for the *current* session
    this.phase = 'countdown'
    this.flag = 'green'
    this.countdown = 0
    this.lights = 0 // 0..5 red columns lit on the gantry
    this.banner = null
    this.drsEnabled = false
    this.bestLapOverall = Infinity
    this.bestSectors = [Infinity, Infinity, Infinity]
    this.fastestLap = null
    this.classification = null
    this.raceStart = 0
    this.leaderFinishTime = Infinity

    this.format = WEEKEND_FORMATS[format] ? format : 'quick'
    this.weekend = [...WEEKEND_FORMATS[this.format].sessions]
    this.weekendIndex = 0
    this.sessionType = sessionType
    this.def = SESSION_DEFS[sessionType] ?? SESSION_DEFS.race
    this.sessionRemaining = this.def.minutes * 60
    this.eliminated = new Set() // driver indices knocked out of qualifying
    this.gridOrder = cars.map((_, i) => i)

    this.safetyCar = { active: false, phase: 'none', timer: 0, lapsLeft: 0 }
    this.vsc = { active: false, timer: 0 }
    this.sectorFlags = ['green', 'green', 'green']
    this.incidents = []

    this.messages = [] // race-control radio feed for the HUD/UI
    this._marshals = null
    this._bound = false
    this._timingPoints = circuit
      ? [0, circuit.sectorStarts[1], circuit.sectorStarts[2]]
      : [0, 0, 0]

    this.state = cars.map((c, i) => this._makeState(c, i))

    // Physics baselines, captured once so repeated `beginSession()` calls never
    // compound them.
    for (const c of cars) {
      const cfg = c.vehicle.cfg
      if (cfg._baseMass == null) cfg._baseMass = cfg.mass
      if (cfg._baseWear == null) cfg._baseWear = cfg.tyreWearRate
    }

    this.standings = []
    this._rank()

    this.uiMode = ui
    this.frontEnd = null
    if (ui !== false && typeof document !== 'undefined') {
      this.frontEnd = new RaceFrontEnd(this, { auto: ui === 'auto' })
    }
  }

  _makeState(c: RaceCar, i: number): RaceCarState {
    const L = this.circuit.length
    const s = isFinite(c.vehicle.trackS) ? c.vehicle.trackS : 0
    // Reuse the ring buffers across `beginSession()`: 650 kB per session
    // otherwise.
    const trace = this.state?.[i]?.trace ?? {
      p: new Float64Array(TRACE_N),
      t: new Float64Array(TRACE_N),
      head: -1,
      count: 0,
      last: -1e9,
    }
    trace.head = -1
    trace.count = 0
    trace.last = -1e9
    return {
      trace,
      index: i,
      code: c.entry.driver.code,
      name: c.entry.driver.name,
      number: c.entry.driver.number,
      team: c.entry.team.name,
      teamShort: c.entry.team.short,
      colour: c.entry.team.primary,

      lapsDone: 0, // completed timing-line crossings
      lap: 1,
      sector: this.circuit.sectorOf(s),
      lapStart: 0,
      sectorStart: 0,
      lastLap: 0,
      bestLap: Infinity,
      currentSectors: [0, 0, 0],
      lastSectors: [0, 0, 0],
      lastSectorStatus: ['', '', ''],
      shownSectors: [0, 0, 0],
      shownStatus: ['', '', ''],
      bestSectorTimes: [Infinity, Infinity, Infinity],
      sectorStatus: ['', '', ''],
      timingArmed: false, // true once the car has crossed the line once
      lapValid: true,
      deletedLaps: 0,

      lastS: s,
      progress: s, // monotonic metres travelled
      position: i + 1,
      gap: 0,
      interval: 0,
      lapped: false,

      compound: c.compound ?? 'medium',
      tyreAge: 0,
      tyreLife: 1,
      fuel: 0,
      fuelStart: 0,
      pit: false,
      pitRequests: 0,
      pitStops: 0,
      pitState: null,
      drs: false,
      drsOpen: false,
      drsArmed: -1,
      penalty: 0,
      penaltyServed: 0,
      penalties: [],
      warnings: 0,
      offTrackTimer: 0,
      blue: false,
      retired: false,
      out: false, // eliminated from qualifying / in the garage
      finished: false,
      finishTime: Infinity,
      jumpStart: false,
      parkS: null, // where a parked/retired car is held
      parkLat: 0,
      startProgress: 0,
      grid: i + 1,
      points: 0,
      _L: L,
    }
  }

  /** The engine builds the session before installing `window.__FORMULA__`, so optional references resolve lazily on the first update. */
  _bindEngine() {
    if (this._bound) return
    const eng = this.engine ?? getFormulaEngine()
    if (!eng) return
    this._bound = true
    this.engine = eng
    this.field = this.field ?? eng.field
    this.environment = this.environment ?? eng.environment
    this.weather = this.weather ?? eng.weather

    this._bindMarshals()
    this.setDifficulty(this.difficulty)
    // The reference lap needs the field's speed profile, which only exists now.
    this._syncStrategy()
    this.frontEnd?.onEngineReady()
  }

  /** Find the marshal-post flag instances. Only the per-instance atlas cell is rewritten, never the geometry. */
  _bindMarshals() {
    const env = this.environment
    if (!env?.group) return
    const posts = env.group.getObjectByName('MarshalPosts')
    if (!posts) return
    const holder: { mesh: InstancedMarshalMesh | null } = { mesh: null }
    posts.traverse((o) => {
      const m = o as InstancedMarshalMesh
      if (
        !holder.mesh &&
        m.isInstancedMesh &&
        m.geometry?.getAttribute('aCell')
      )
        holder.mesh = m
    })
    const mesh = holder.mesh as InstancedMarshalMesh | null
    if (!mesh) return
    const cell = mesh.geometry!.getAttribute('aCell')!
    const sectors = new Int8Array(mesh.count)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, _m)
      _v.setFromMatrixPosition(_m)
      sectors[i] = this.circuit.sectorOf(this.circuit.nearest(_v).s)
    }
    this._marshals = {
      mesh,
      cell,
      sectors,
      shown: new Int8Array(mesh.count).fill(-1),
    }
  }

  _updateMarshals() {
    const m = this._marshals
    if (!m) return
    let dirty = false
    for (let i = 0; i < m.mesh.count; i++) {
      const f =
        this.flag === 'chequered' || this.flag === 'red'
          ? this.flag === 'red'
            ? FLAG_CELL.yellow
            : FLAG_CELL.chequered
          : this.sectorFlags[m.sectors[i]] === 'yellow' ||
              this.sectorFlags[m.sectors[i]] === 'double'
            ? FLAG_CELL.yellow
            : this._anyBlueIn(m.sectors[i])
              ? FLAG_CELL.blue
              : FLAG_CELL.team
      if (m.shown[i] !== f) {
        m.shown[i] = f
        m.cell.setX(i, f)
        dirty = true
      }
    }
    if (dirty) m.cell.needsUpdate = true
  }

  _anyBlueIn(sector: number): boolean {
    for (const st of this.state) {
      if (
        st.blue &&
        this.circuit.sectorOf(this.cars[st.index].vehicle.trackS) === sector
      )
        return true
    }
    return false
  }

  /** Legacy entry point: arm a grand prix and run the lights. */
  start() {
    this.beginSession('race', { lights: true })
    return this
  }

  beginWeekend(
    format: string = this.format,
    opts: BeginSessionOptions = {},
  ): this {
    this.format = WEEKEND_FORMATS[format] ? format : 'quick'
    this.weekend = [...WEEKEND_FORMATS[this.format].sessions]
    this.weekendIndex = 0
    this.eliminated.clear()
    this.qualifyingResult = null
    this.championship = new Map()
    for (const st of this.state) st.points = 0
    return this.beginSession(this.weekend[0], opts)
  }

  advanceWeekend(opts: BeginSessionOptions = {}): boolean {
    if (this.weekendIndex >= this.weekend.length - 1) return false
    this.weekendIndex++
    return this.beginSession(this.weekend[this.weekendIndex], opts) && true
  }

  get nextSessionType(): string | null {
    return this.weekendIndex < this.weekend.length - 1
      ? this.weekend[this.weekendIndex + 1]
      : null
  }

  /** Arm a session. Qualifying and practice roll out on a flying lap; the race stages the grid and formation lap. */
  beginSession(type: string, opts: BeginSessionOptions = {}): this {
    this._bindEngine()
    const def = SESSION_DEFS[type] ?? SESSION_DEFS.race
    this.sessionType = type
    this.def = def
    this.sessionTime = 0
    this.sessionRemaining = (opts.minutes ?? def.minutes) * 60
    this.classification = null
    this.fastestLap = null
    this.bestLapOverall = Infinity
    this.bestSectors = [Infinity, Infinity, Infinity]
    this.flag = 'green'
    this.sectorFlags = ['green', 'green', 'green']
    this.banner = null
    this.messages.length = 0
    this.leaderFinishTime = Infinity
    this.safetyCar = { active: false, phase: 'none', timer: 0, lapsLeft: 0 }
    this.vsc = { active: false, timer: 0 }
    this.incidents.length = 0
    this._chequeredHold = 100
    this._restorePace()
    if (opts.laps) this.totalLaps = opts.laps

    // Everyone who was knocked out of qualifying is back in for the race.
    if (type === 'race' || type === 'practice') this.eliminated.clear()

    // Reset per-driver state but keep identity and championship points.
    this.state.forEach((st, i) => {
      const fresh = this._makeState(this.cars[i], i)
      fresh.points = st.points
      fresh.grid = st.grid
      Object.assign(st, fresh)
      st.out = def.solo ? i !== this.playerIndex : this.eliminated.has(i)
      const car = this.cars[i]
      car.inPit = false
      car.vehicle.drsActive = car.vehicle.drsAvailable = false
      if (car.ai) car.ai.pitRequested = false
    })

    this._syncActive()
    if (type === 'race') this._stageGrid(opts)
    else this._stageFlying(opts)

    this._syncStrategy()
    this._rank()
    return this
  }

  /** A grid nobody qualified for. Ordering by pace reproduces the entry list, teams in pairs; `QUALI_SPREAD` scales the deficit to a qualifying one (~2 s pole to P20), and `playerSlot` (1-based) forces the player into a slot afterwards. */
  seedGrid({
    scatter = 0.2,
    playerSlot = null,
  }: { scatter?: number; playerSlot?: number | null } = {}): this {
    const ref = this._reference()
    const lap = ref?.lap ?? 68
    const QUALI_SPREAD = 1.15
    const rng = makeRng(hashSeed(`grid:${this.format}:${this.cars.length}`))
    const paceOf = (index: number): number =>
      this.cars[index].ai?.persona?.paceScale ?? NaN
    const paces = this.cars
      .map((_, i) => paceOf(i))
      .filter(isFinite)
      .sort((a, b) => a - b)
    const median = paces.length ? paces[paces.length >> 1] : 1
    // The player has no persona; their team-mate in the same car is the honest
    // estimate, else the field median.
    const mate = this.cars.findIndex(
      (c, i) =>
        i !== this.playerIndex &&
        c.entry.team === this.cars[this.playerIndex]?.entry.team &&
        isFinite(paceOf(i)),
    )
    const playerPace = mate >= 0 ? paceOf(mate) : median

    const rows = this.state.map((st) => {
      const pace = isFinite(paceOf(st.index)) ? paceOf(st.index) : playerPace
      const t =
        (1 / clamp(pace, 0.5, 1) - 1) * lap * QUALI_SPREAD +
        (rng() - 0.5) * 2 * scatter
      return { index: st.index, t }
    })
    rows.sort((a, b) => a.t - b.t)

    let order = rows.map((r) => r.index)
    if (playerSlot != null) {
      const want = clamp(Math.round(playerSlot), 1, order.length) - 1
      order = order.filter((i) => i !== this.playerIndex)
      order.splice(want, 0, this.playerIndex)
    }
    this.gridOrder = order
    // The timesheet that would have produced this grid, pole-relative. A forced
    // player's own entry is fiction, so it is NaN.
    const t0 = rows[0].t
    const byIndex = new Map(rows.map((r) => [r.index, r.t - t0]))
    this.gridTimes = order.map((i) =>
      playerSlot != null && i === this.playerIndex ? NaN : byIndex.get(i)!,
    )
    return this
  }

  get staging(): boolean {
    return (
      this.phase === 'formation' ||
      this.phase === 'grid' ||
      this.phase === 'countdown'
    )
  }

  private _placeOnGrid(): void {
    if (this.engine) this.engine._autoDriver = null
    this.gridOrder.forEach((carIndex, slotIndex) => {
      const slot = this.circuit.gridSlot(slotIndex)
      const car = this.cars[carIndex]
      car.vehicle.reset({ s: slot.s, lateral: slot.lateral, speed: 0 })
      const st = this.state[carIndex]
      st.grid = slotIndex + 1
      st.position = slotIndex + 1
      st.lastS = slot.s
      // `progress` is monotonic metres, so the grid sits BEHIND the line: pole
      // on -18 m, each car 8.4 m further back.
      st.progress = slot.s - this.circuit.length
      st.startProgress = st.progress
      if (car.ai) {
        car.ai.lateralBias = slot.lateral
        car.ai.launched = false
        car.ai.launchTimer = 0
        car.ai.mode = 'race'
      }
      if (this.field) {
        car.distance = 0
        car.lastS = slot.s
        car.lap = 1
        car.inPit = false
      }
    })
  }

  _stageGrid(opts: BeginSessionOptions = {}): void {
    // No qualifying result (quick race, or a restart before Saturday) — invent
    // a believable one.
    if (opts.seedGrid !== false && !this.qualifyingResult) {
      this.seedGrid({ playerSlot: opts.playerSlot ?? this.playerSlot ?? null })
    }
    const order = this.gridOrder
    this._placeOnGrid()

    // The formation lap is staged over the last ~1.1 km — the part television
    // shows — keeping it to about half a minute.
    this.formationLaps = opts.formation === false ? 0 : 1
    const runIn = Math.min(
      this.circuit.length - 40,
      opts.formationMetres ?? 1150,
    )
    this._formation = {
      t: 0,
      total: runIn,
      dist: 0,
      s0: this.circuit.wrapS(this.circuit.gridSlot(0).s - runIn),
    }
    this.phase = this.formationLaps > 0 ? 'formation' : 'grid'
    if (this.formationLaps > 0) {
      order.forEach((carIndex, slotIndex) => {
        const back = slotIndex * 11.5
        const s = this.circuit.wrapS(this._formation!.s0 - back)
        this._kinematic(
          this.cars[carIndex],
          s,
          this.circuit.racingLineOffset(s),
          22,
          1 / 60,
        )
        this.state[carIndex].lastS = s
        this.state[carIndex].progress = s - this.circuit.length
      })
    }
    this.countdown = 0
    this.lights = 0
    this.raceStart = 0
    this.drsEnabled = false
    if (this.formationLaps > 0) this._say('formationLap', 'msgFormationLap')
    else {
      this._say('grid', 'msgFieldForming')
      this._armLights()
    }
  }

  _stageFlying(_opts: BeginSessionOptions = {}): void {
    const c = this.circuit
    const n = this.cars.length
    this.cars.forEach((car, i) => {
      const st = this.state[i]
      if (st.out) {
        this._parkInGarage(car, st)
        return
      }
      const s = c.wrapS((i / n) * c.length + 30)
      const lat = c.racingLineOffset(s)
      const pace = this._paceAt(s) * 0.92
      car.vehicle.reset({ s, lateral: lat, speed: pace })
      st.lastS = s
      st.progress = s
      st.timingArmed = false
      if (car.ai) {
        car.ai.launched = true
        car.ai.mode = 'race'
        car.ai.launchTimer = 0
      }
      if (this.field) {
        car.distance = 0
        car.lastS = s
        car.lap = 1
        car.inPit = false
      }
    })
    this.phase = 'running'
    this.flag = 'green'
    this.drsEnabled = true
    this.lights = 0
    this.environment?.setStartLights?.(0)
    this._say(
      this.def.labelKey,
      tf('msgGreenLight', { name: t(this.def.labelKey) }),
    )
  }

  _paceAt(s: number): number {
    const p = this.field?.profile
    if (!p) return 55
    return p[this.circuit.sampleIndex(s)] ?? 55
  }

  assistsEnabled = true
  setDifficulty(key: string, assists = this.assistsEnabled): this {
    this.assistsEnabled = assists
    const d = DIFFICULTIES[key] ?? DIFFICULTIES.pro
    this.difficulty = DIFFICULTIES[key] ? key : 'pro'
    for (const c of this.cars) {
      if (c.ai && c.ai.persona) {
        c.ai.persona._baseSkill = c.ai.persona._baseSkill ?? c.ai.persona.skill
        const s = clamp(
          c.ai.persona._baseSkill * (0.72 + d.ai * 0.3),
          0.55,
          1.0,
        )
        c.ai.persona.skill = s
        c.ai.persona.paceScale = clamp(0.938 + s * 0.062, 0.9, 1.0)
        c.ai.persona.brakeConfidence = clamp(0.8 + s * 0.155, 0.72, 0.965)
      }
    }
    const player = this.cars[this.playerIndex]?.vehicle
    player?.setAssists?.({
      traction: assists ? d.assists.tc : 0,
      abs: assists ? d.assists.abs : 0,
      stability: assists ? d.assists.stability : 0,
    })
    return this
  }

  _armLights(): void {
    this.phase = 'countdown'
    this.lights = 0
    this.countdown = 5.6
    // The hold after the fifth light is genuinely random, 0.2–3.0 s.
    this._lightHold = 0.9 + this.rng() * 1.9
    this._lightsT = 0
    this.environment?.setStartLights?.(0)
    for (const st of this.state) st.startProgress = st.progress
    this._say('lights', 'msgStartingProcedure')
  }

  _updateLights(dt: number): void {
    this._lightsT = this._lightsT! + dt
    // 1 s per light, five lights, then the hold, then out.
    const n = Math.min(5, Math.floor(this._lightsT! / 1.0))
    if (n !== this.lights) {
      this.lights = n
      this.environment?.setStartLights?.(n)
    }
    this.countdown = Math.max(0, 5.0 + this._lightHold! - this._lightsT!)

    for (const st of this.state) {
      if (st.out || st.retired) continue
      // Jump start: 30 cm of creep before the lights go out.
      if (
        !st.jumpStart &&
        st.progress - st.startProgress > 0.3 &&
        this._lightsT! > 1.0
      ) {
        st.jumpStart = true
        this.addPenalty(st.index, 5, 'penaltyJumpStart')
      }
    }
    if (this._lightsT! >= 5.0 + this._lightHold!) {
      this.lights = 0
      this.environment?.setStartLights?.(0)
      this.phase = 'green'
      this.flag = 'green'
      this.raceStart = this.time
      this.countdown = 0
      for (const st of this.state) {
        st.lapStart = this.time
        st.sectorStart = this.time
        st.sector = 0
      }
      this._say('lightsOut', 'msgLightsOut')
    }
  }

  /** The formation lap is choreographed, not simulated: the field snakes round in grid order at warm-up pace and slots back onto the boxes — far more robust than asking twenty AI drivers to hold formation, and closer to television. */
  _updateFormation(dt: number): void {
    const c = this.circuit
    const f = this._formation!
    f.t += dt

    const LEAD_PACE = 40 // m/s, a proper warm-up pace
    const total = f.total
    const remaining = total - f.dist
    const ramp = Math.min(1, 0.55 + f.t / 3.0)
    const slow = clamp(remaining / 170, 0.1, 1)
    const leadSpeed = LEAD_PACE * ramp * slow
    f.dist = Math.min(total, f.dist + leadSpeed * dt)
    const toGrid = total - f.dist
    const pole = c.gridSlot(0).s
    const spread = clamp(toGrid / 260, 0, 1)

    this.gridOrder.forEach((carIndex, slotIndex) => {
      const car = this.cars[carIndex]
      const st = this.state[carIndex]
      if (st.out || st.retired) return
      const slot = c.gridSlot(slotIndex)
      const back = lerp(pole - slot.s, slotIndex * 11.5, spread)
      const s = c.wrapS(pole - toGrid - back)
      // Weave: warming the tyres is the whole point of the lap.
      const weave =
        Math.sin(f.t * 1.7 + slotIndex * 0.9) *
        1.5 *
        clamp(remaining / total, 0, 1) *
        Math.min(1, f.t)
      const blend = clamp((remaining - 40) / 170, 0, 1)
      const lat = lerp(slot.lateral, c.racingLineOffset(s) + weave, blend)
      this._kinematic(
        car,
        s,
        lat,
        Math.max(0, leadSpeed - slotIndex * 0.02),
        dt,
      )
      st.lastS = car.vehicle.trackS
      st.progress = pole - c.length - toGrid - back
    })

    this.banner = 'formationLap'
    if (f.dist >= total) {
      this._placeOnGrid()
      this.phase = 'grid'
      this._gridTimer = 2.2
      this.banner = 'grid'
      this._say('grid', 'msgFieldFormed')
    }
  }

  /** Integrating `1/v` along the AI speed profile gives the time to any point on the circuit — the delta reference used before a driver has set a lap. */
  _reference() {
    if (this._ref) return this._ref
    const p = this.field?.profile
    const c = this.circuit
    if (!p || !p.length) return null
    const step = c.step
    const cum = new Float64Array(p.length + 1)
    for (let i = 0; i < p.length; i++)
      cum[i + 1] = cum[i] + step / Math.max(12, p[i])
    // The quasi-steady-state solve is optimistic by a couple of percent.
    const SLACK = 1.028
    for (let i = 0; i <= p.length; i++) cum[i] *= SLACK
    const timeAt = (s: number): number => {
      const f = c.wrapS(s) / step
      const i = Math.min(p.length - 1, Math.floor(f))
      return lerp(cum[i], cum[i + 1], f - i)
    }
    const lap = cum[p.length]
    const splits = [0, timeAt(c.sectorStarts[1]), timeAt(c.sectorStarts[2])]
    const sectors = [
      splits[1] - splits[0],
      splits[2] - splits[1],
      lap - splits[2],
    ]
    this._ref = { cum, timeAt, lap, sectors, splits }
    return this._ref
  }

  /** Give every driver an already-running lap consistent with where they are on the circuit, for captures or resumes with no timing history. */
  seedReferenceTimes({ spread = true }: { spread?: boolean } = {}): this {
    const ref = this._reference()
    if (!ref) return this

    // The timesheet must agree with the running order: seeding pace purely from
    // the persona lets the leader be a second a lap slower than the car fourth
    // on the road, which reads as fake. The deficit is mostly a function of
    // *position*.
    const byRoad = [...this.state].sort((a, b) => b.progress - a.progress)
    const rank = new Map(byRoad.map((st, i) => [st.index, i]))
    const n = Math.max(1, byRoad.length - 1)
    const rng = makeRng(hashSeed(`sheet:${this.sessionType}`))
    const jitter = new Map(
      this.state.map((st) => [st.index, (rng() - 0.5) * 2]),
    )
    const paceOf = (st: RaceCarState): number => {
      if (!spread) return 1
      const pos = (rank.get(st.index) ?? 0) / n // 0 = leader
      const persona =
        1 / clamp(this.cars[st.index].ai?.persona?.paceScale ?? 1, 0.5, 1)
      // 0 → +2.4% over the field, plus a quarter of the persona's own deficit
      // and ±0.25% of scatter: ~1.7 s spread over a 68 s lap.
      const k =
        1 + pos * 0.024 + (persona - 1) * 0.25 + jitter.get(st.index)! * 0.0025
      return clamp(k, 0.99, 1.06)
    }
    let bestSeen = Infinity,
      bestBy = null
    for (const st of this.state) {
      const v = this.cars[st.index].vehicle
      const k = paceOf(st)
      const sector = this.circuit.sectorOf(v.trackS)
      const elapsed = ref.timeAt(v.trackS) * k
      st.timingArmed = true
      st.lapStart = this.time - elapsed
      st.sector = sector
      st.sectorStart = this.time - (elapsed - ref.splits[sector] * k)
      st.currentSectors = [0, 0, 0]
      st.sectorStatus = ['', '', '']
      // THE PREVIOUS LAP SPLITS MUST ADD UP TO IT: the HUD prints `LAST` under
      // the lap in progress, so scaling the sectors by `k` while the lap got
      // `k*1.011` opened a one-second hole.
      const lastK = k * 1.011
      st.lastLap = ref.lap * lastK
      const skew = ref.sectors.map(() => 1 + (rng() - 0.5) * 0.02)
      const raw = ref.sectors.map((t, i) => t * lastK * skew[i])
      const sum = raw[0] + raw[1] + raw[2]
      st.lastSectors = raw.map((t) => (t * st.lastLap) / sum)
      st.lastSectorStatus = ['yellow', 'yellow', 'yellow']
      for (let i = 0; i < sector; i++) st.currentSectors[i] = ref.sectors[i] * k
      st.bestSectorTimes = ref.sectors.map((t) => t * k * 1.004)
      st.bestLap = ref.lap * k * 1.004
      st.lapValid = true
      if (st.bestLap < bestSeen) {
        bestSeen = st.bestLap
        bestBy = st
      }
    }
    this.bestLapOverall = bestSeen
    // Session best must include the splits banked on the lap in progress, or a
    // 'purple' sector reads quicker than the best it was graded against.
    this.bestSectors = [0, 1, 2].map((i) =>
      Math.min(
        ...this.state.map((s) => s.bestSectorTimes[i]),
        ...this.state.map((s) =>
          s.currentSectors[i] > 0 ? s.currentSectors[i] : Infinity,
        ),
      ),
    )
    for (const st of this.state) {
      for (let i = 0; i < 3; i++) {
        if (st.currentSectors[i] <= 0) continue
        st.sectorStatus[i] =
          st.currentSectors[i] <= this.bestSectors[i] + 1e-9
            ? 'purple'
            : st.currentSectors[i] <= st.bestSectorTimes[i] + 1e-9
              ? 'green'
              : 'yellow'
      }
    }
    if (bestBy) {
      this.fastestLap = {
        code: bestBy.code,
        index: bestBy.index,
        time: bestBy.bestLap,
        colour: bestBy.colour,
        lap: Math.max(1, bestBy.lapsDone),
      }
    }
    return this
  }

  /** Put race control into a state that flatters the shot being taken. */
  _poseForCapture(shot: string): void {
    this._bindEngine()
    this.def = SESSION_DEFS[this.sessionType]
    this._lastShot = shot
    this.paused = false
    this.frontEnd?.dispose()
    if (shot === 'grid') {
      // Five reds on the gantry: the moment every grid photograph is taken.
      this.phase = 'countdown'
      this.lights = 5
      this.countdown = 1.2
      this.banner = 'grid'
      this.messages.length = 0
      this.environment?.setStartLights?.(5)
      // The harness stages the grid by CAR INDEX (the entry list), so both cars
      // of every team sat side by side in all ten rows. `gridOrder` is the
      // authority on who starts where.
      this.gridOrder.forEach((carIndex, slot) => {
        const st = this.state[carIndex]
        st.grid = slot + 1
        st.position = slot + 1
        const box = this.circuit.gridSlot(slot)
        const car = this.cars[carIndex]
        car.vehicle.reset({ s: box.s, lateral: box.lateral, speed: 0 })
        st.lastS = box.s
        st.lapsDone = 0
        st.progress = box.s - this.circuit.length
        if (this.field) {
          car.distance = 0
          car.lastS = box.s
          car.lap = 1
          car.inPit = false
        }
      })
      this._rank()
      this.field?.syncModels?.()
      return
    }
    this.phase = this.sessionType === 'race' ? 'green' : 'running'
    this.flag = 'green'
    this.sectorFlags = ['green', 'green', 'green']
    this.banner = null
    // `banner` falls back to the newest race-control message, and the staging
    // messages ('formationLap', 'lights') are still in the feed — they would
    // caption a green-flag frame wrongly.
    this.messages.length = 0
    this.incidents.length = 0
    // `this.time` is 0 on the frame a capture is armed, so `||` would leave the
    // race start and every elapsed time at zero.
    if (!(this.raceStart > 0)) this.raceStart = Math.max(1e-3, this.time)
    this.drsEnabled = true
    this.environment?.setStartLights?.(0)
    for (const st of this.state) {
      st.pitState = null
      st.pit = false
      st.pitRequested = false
      // Mid-race means lap 3 or later: DRS arms from lap 3, and the `hud` shot
      // is a run down a DRS straight.
      st.lapsDone = Math.max(st.lapsDone, 2)
      st.tyreFittedLap = st.lapsDone - 2
    }
    // Only the `hud` shot puts the tower on screen, so only its staging has to
    // survive being read as a timing screen; other shots are composed around
    // the car.
    if (shot === 'hud') {
      this._respaceForCapture(shot)
      // Lap 3 is the lap DRS is enabled — a real race-control call, and what
      // fills the HUD's one contextual slot.
      this._say('drsEnabled', '')
    }
    // The harness drops the field mid-circuit with no history: rebuild one,
    // distance first — `seedReferenceTimes` seeds pace from where each driver
    // is on the road.
    this._rebaseline()
    // The harness drops the field past the detection loop it would have had to
    // cross, so re-run that decision rather than leaving every car un-armed.
    const zones = this.circuit.drsZones
    for (const st of this.state) {
      st.drsArmed = -1
      const z = (zones as readonly (RaceCircuitDrsZone | null)[]).indexOf(
        this.circuit.drsZoneAt(this.cars[st.index].vehicle.trackS),
      )
      if (z >= 0) this._armDRS(st, z)
    }
    this.seedReferenceTimes()
    this._rank()
  }

  /** Spread the field by TIME, not metres: the harness's fixed 19 m (~0.22 s) gave every interval between +0.16 and +1.82 — twenty cars nose to tail eight seconds apart. An interval ladder from ~0.45 s at the front to ~1.4 s at the back, plus 2-5 s group breaks, inverted through the reference lap; the player is never moved. */
  _respaceForCapture(shot: string): this {
    const ref = this._reference()
    const c = this.circuit
    if (!ref || !this.field) return this
    const L = c.length
    const lapT = ref.lap
    const cum = ref.cum
    const step = c.step

    const sAtTime = (tt: number): number => {
      let t = tt % lapT
      if (t < 0) t += lapT
      let lo = 0,
        hi = cum.length - 1
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (cum[mid] <= t) lo = mid
        else hi = mid
      }
      const span = cum[hi] - cum[lo]
      return c.wrapS((lo + (span > 1e-9 ? (t - cum[lo]) / span : 0)) * step)
    }

    // KEEP THE FIELD ON THE ROAD — offset toward the centre wherever the racing
    // line runs near the edge.
    const paceAt = (at: number): number =>
      (this.field!.profile?.[c.sampleIndex(at)] ?? 60) * 0.97

    const player = this.state[this.playerIndex]
    const pS = this.cars[this.playerIndex].vehicle.trackS
    const relative = (st: RaceCarState): number => {
      let d = this.cars[st.index].vehicle.trackS - pS
      if (d > L / 2) d -= L
      if (d < -L / 2) d += L
      return d
    }
    const list = this.state
      .filter((st) => !st.out)
      .sort((a, b) => relative(b) - relative(a))
    const pi = Math.max(0, list.indexOf(player))
    const n = Math.max(1, list.length - 1)

    const rng = makeRng(hashSeed(`spacing:${shot}:${list.length}`))
    const iv = [0]
    for (let i = 1; i < list.length; i++) {
      let g = 0.45 + 0.95 * (i / n) + (rng() - 0.5) * 0.34
      if (rng() < 0.17) g += 2.0 + rng() * 2.8 // the field breaks into groups
      iv.push(Math.max(0.3, g))
    }
    // The player is in a fight: the car ahead sits inside the 1 s DRS window
    // (making the player's own DRS pill legitimate) and the car behind is on
    // the tail.
    if (pi > 0) iv[pi] = 0.42
    if (pi + 1 < iv.length) iv[pi + 1] = 0.58
    const cumGap = [0]
    for (let i = 1; i < list.length; i++) cumGap.push(cumGap[i - 1] + iv[i])

    const tPlayer = ref.timeAt(pS)
    for (let i = 0; i < list.length; i++) {
      const st = list[i]
      if (st === player) continue
      const tt = tPlayer + (cumGap[pi] - cumGap[i])
      const at = sAtTime(tt)
      // A lap time past the line means the NEXT lap, back past it the previous.
      // `progress` is rebuilt from `lapsDone` straight after, so the running
      // order only stays right if both agree.
      st.lapsDone = Math.max(0, (st.lapsDone ?? 2) + Math.floor(tt / lapT))
      const car = this.cars[st.index]
      car.vehicle.reset({
        s: at,
        lateral: laneOffset(c, at, i % 2 ? 1 : -1),
        speed: paceAt(at),
      })
      st.lastS = at
      if (this.field) {
        car.lastS = at
        car.lap = st.lapsDone + 1
        car.inPit = false
      }
    }
    this.field?.syncModels?.()
    return this
  }

  /** Re-derive the monotonic distance from where the cars are. Anything that moves the field without driving it there — a capture restage, a resume, a red-flag grid — must call this or `progress` describes the old positions. */
  _rebaseline() {
    const L = this.circuit.length
    for (const st of this.state) {
      const s = this.cars[st.index].vehicle.trackS
      st.lastS = s
      st.progress = st.lapsDone * L + s
      st.trace.head = -1
      st.trace.count = 0
      st.trace.last = -1e9
    }
    return this
  }

  get capturing(): boolean {
    return !!this.engine?.captureShot
  }

  /** Skip straight to the grid (the player pressing through the formation). */
  skipFormation(): void {
    if (this.phase !== 'formation') return
    this._formation!.dist = this._formation!.total
  }

  /** Drive a car by pose along the circuit, for the formation lap, the pit lane and cars parked in the garage. */
  _kinematic(
    car: RaceCar,
    s: number,
    lateral: number,
    speed: number,
    dt: number,
    lift = 0,
  ): void {
    const v = car.vehicle
    const c = this.circuit
    const sm = c.sampleAt(s)
    c.pointAt(s, lateral, 0, v.position)
    v.position.y += lift
    v.yaw = Math.atan2(-sm.tangent.x, -sm.tangent.z)
    _q.setFromAxisAngle(_up, v.yaw)
    v.quaternion.copy(_q)
    // `speed`/`speedKph` are getters over (u, v) — drive the body velocity.
    v.u = speed
    v.v = 0
    v.yawRate = 0
    v.trackS = s
    v.trackLateral = lateral
    const r = v.cfg.wheelRadius ?? 0.36
    for (let i = 0; i < 4; i++) {
      v.wheelOmega[i] = speed / r
      v.wheelSpin[i] = (v.wheelSpin[i] + (speed / r) * dt) % (Math.PI * 2)
      v.slipRatio[i] = 0
      v.slipAngle[i] = 0
    }
    v.controls.throttle = speed > 1 ? 0.22 : 0
    v.controls.brake = 0
    v.controls.steer = 0
    v.rpm = clamp(3200 + speed * 120, 3000, v.cfg.redline ?? 12500)
    v.gear = speed < 6 ? 1 : speed < 20 ? 2 : 3

    // Physics kept stepping on a surface it has no business on, so the vertical
    // state is nonsense — settle it or the car bounces on its springs.
    v.heave = 0
    v.heaveVel = 0
    v.pitchBody = 0
    v.pitchVel = 0
    v.rollBody = 0
    v.rollVel = 0
    v.pitch = 0
    v.roll = 0
    v.gLat = 0
    v.gLong = 0
    for (let i = 0; i < 4; i++) {
      v.wheelZ[i] = 0
      v.wheelZVel[i] = 0
      v.suspension[i] = 0
      v.lockup[i] = 0
    }
    v._updateTelemetry?.()
  }

  // Parked cars leave the active field. Only a real pit stop sets car.inPit.
  _parkInGarage(car: RaceCar, st: RaceCarState): void {
    const c = this.circuit
    st.parkS = c.wrapS(-150 + Math.floor(st.index / 2) * 15)
    st.parkLat = -(c.halfWidth + 10.5)
    st.out = true
    this._kinematic(car, st.parkS, st.parkLat, 0, 1 / 60)
  }

  _syncActive() {
    this.field?.setActive(
      this.state.filter((st) => !st.out && !st.retired).map((st) => st.index),
    )
  }

  update(dt: number): void {
    if (!this._bound) this._bindEngine()
    if (this.paused) return

    const t0 = this.time
    this.time += dt
    this.sessionTime += dt

    // A capture owns the field: observe and report, never steer.
    if (this.capturing) {
      if (this._lastShot !== this.engine!.captureShot) {
        this._lastShot = this.engine!.captureShot
        this._poseForCapture(this.engine!.captureShot!)
      }
      for (let i = 0; i < this.cars.length; i++)
        this._updateCar(this.cars[i], this.state[i], t0, dt)
      this._updateStrategy(dt)
      this._rank()
      this._updateDRS()
      return
    }

    switch (this.phase) {
      case 'formation':
        this._updateFormation(dt)
        break
      case 'grid':
        this._gridTimer = this._gridTimer! - dt
        this.banner = 'grid'
        if (this._gridTimer! <= 0) this._armLights()
        break
      case 'countdown':
        this._updateLights(dt)
        break
      case 'red':
        this._updateRedFlag(dt)
        break
      default:
        break
    }

    // Timing runs in every phase so out-laps and formation laps are tracked.
    for (let i = 0; i < this.cars.length; i++) {
      this._updateCar(this.cars[i], this.state[i], t0, dt)
    }

    this._updateStrategy(dt)
    this._updatePits(dt)

    this._updateSafetyCar(dt)
    this._rank()
    this._updateFlags(dt)
    this._updateDRS()
    this._updateSessionClock(dt)
    this._updateMarshals()
    this._pruneMessages(dt)
  }

  _updateCar(car: RaceCar, st: RaceCarState, t0: number, dt: number): void {
    if (st.out || st.retired) return
    const v = car.vehicle
    const c = this.circuit
    const L = c.length
    const s = v.trackS

    const ds = wrapDelta(st.lastS, s, L)
    const prevS = st.lastS
    st.lastS = s
    // A teleport (capture or red-flag restage) must not fake a lap or corrupt
    // `progress`: `wrapDelta` caps the step at half a lap, so rebuild the
    // distance from laps completed instead.
    const teleport = Math.abs(ds) > TELEPORT_M
    if (teleport) {
      st.progress = st.lapsDone * L + s
      st.trace.head = -1
      st.trace.count = 0
      st.trace.last = -1e9
    } else {
      st.progress += ds
    }
    this._pushTrace(st)

    if (!teleport && ds > 0) {
      for (let k = 0; k < 3; k++) {
        const p = this._timingPoints[k]
        const d = forwardDelta(prevS, p, L)
        if (d < ds) {
          const tCross = t0 + dt * (d / ds)
          this._onTimingLine(car, st, k, tCross)
        }
      }
      // Being within a second HERE grants the flap for the zone that follows.
      // Measuring continuously on the straight would grant DRS to a whole train
      // and take it away when the driver closes up.
      const zones = this.circuit.drsZones
      for (let z = 0; z < zones.length; z++) {
        if (forwardDelta(prevS, zones[z].detectS, L) < ds) this._armDRS(st, z)
      }
    }

    st.tyreAge = st.timingArmed ? st.lapsDone - (st.tyreFittedLap ?? 0) : 0
    st.lap = clamp(st.lapsDone + 1, 1, Math.max(1, this.totalLaps))
    this._trackLimits(car, st, dt)
  }

  /** Crossing timing point `k` (0 = start/finish) — the only place lap and sector times are minted. */
  _onTimingLine(
    car: RaceCar,
    st: RaceCarState,
    k: number,
    tCross: number,
  ): void {
    const prevSector = (k + 2) % 3

    if (st.timingArmed && st.sectorStart > 0) {
      const t = tCross - st.sectorStart
      if (t > 3 && t < 400) {
        st.currentSectors[prevSector] = t
        this._gradeSector(st, prevSector, t)
      }
    }
    st.sectorStart = tCross
    st.sector = k

    if (k !== 0) return

    if (!st.timingArmed) {
      // First crossing of the session: the clock starts here. In a race the lap
      // is already running (F1 times lap 1 from lights out).
      st.timingArmed = true
      st.lapStart =
        this.sessionType === 'race' && this.raceStart > 0
          ? this.raceStart
          : tCross
      // A LAP IS A LAP WORTH OF ROAD, not just a crossing. `_stageGrid` puts
      // the field tens of metres BEHIND the line, so the first crossing was
      // banked as a complete lap — a 13-second "fastest lap of the race" that
      // poisoned every delta, gap and sector grade on the tower.
      const covered = st.progress - (st.startProgress ?? st.progress)
      if (this.sessionType === 'race' && covered > this.circuit.length * 0.5) {
        st.lapsDone += 1
        this._recordLap(st, tCross - st.lapStart, tCross)
      }
      st.lapStart = tCross
      st.lapValid = true
      st.currentSectors = [0, 0, 0]
      return
    }

    st.lapsDone += 1
    this._recordLap(st, tCross - st.lapStart, tCross)
    st.lapStart = tCross
    st.lastSectors = [...st.currentSectors]
    st.lastSectorStatus = [...st.sectorStatus]
    st.currentSectors = [0, 0, 0]
    st.sectorStatus = ['', '', '']
    st.lapValid = true

    if (this.sessionType === 'race') this._checkRaceFinish(car, st, tCross)
  }

  _recordLap(st: RaceCarState, lapTime: number, tCross: number): void {
    if (!(lapTime > 12 && lapTime < 500)) return
    st.lastLapRaw = lapTime
    if (!st.lapValid) {
      st.deletedLaps++
      st.lastLap = lapTime
      st.lastLapDeleted = true
      this._say('lapDeleted', tf('msgLapDeleted', { code: st.code }), 'warn')
      return
    }
    st.lastLapDeleted = false
    st.lastLap = lapTime
    if (lapTime < st.bestLap) st.bestLap = lapTime
    if (lapTime < this.bestLapOverall) {
      this.bestLapOverall = lapTime
      this.fastestLap = {
        code: st.code,
        index: st.index,
        time: lapTime,
        colour: st.colour,
        lap: st.lapsDone,
      }
      this._say('fastestLap', `${st.code}  ${formatLapTime(lapTime)}`, 'purple')
    }
    st.lineTime = tCross
  }

  _gradeSector(st: RaceCarState, i: number, t: number): void {
    if (t < st.bestSectorTimes[i]) st.bestSectorTimes[i] = t
    if (t < this.bestSectors[i] && st.lapValid) {
      this.bestSectors[i] = t
      st.sectorStatus[i] = 'purple'
    } else if (t <= st.bestSectorTimes[i] + 1e-9) {
      st.sectorStatus[i] = 'green'
    } else {
      st.sectorStatus[i] = 'yellow'
    }
  }

  /** All four wheels beyond the white line for more than `TRACK_LIMIT_HOLD` seconds is a violation: practice and qualifying delete the lap, the race gives three warnings then five seconds per further offence. */
  _trackLimits(car: RaceCar, st: RaceCarState, dt: number): void {
    if (
      st.pit ||
      st.out ||
      st.retired ||
      this.phase === 'formation' ||
      this.capturing
    ) {
      st.offTrackTimer = 0
      return
    }
    const v = car.vehicle
    const beyond =
      Math.abs(v.trackLateral) - (this.circuit.halfWidth + TRACK_LIMIT_MARGIN)
    if (beyond > 0 && v.speed > 12) {
      st.offTrackTimer += dt
      if (st.offTrackTimer > TRACK_LIMIT_HOLD && !st.offFlagged) {
        st.offFlagged = true
        st.lapValid = false
        st.warnings++
        st.offSide = Math.sign(v.trackLateral)
        if (this.sessionType === 'race') {
          if (st.warnings > 3) this.addPenalty(st.index, 5, 'trackLimits')
          else if (st.index === this.playerIndex) {
            this._say(
              'trackLimits',
              tf('msgWarning', { n: st.warnings }),
              'warn',
            )
          }
        } else if (st.index === this.playerIndex) {
          this._say('lapInvalidated', 'msgTrackLimitsDeleted', 'warn')
        }
      }
      // A long excursion is an incident: local yellows.
      if (st.offTrackTimer > 2.5)
        this._raiseIncident(st, v.speed < 6 ? 'double' : 'yellow')
    } else {
      st.offTrackTimer = 0
      st.offFlagged = false
    }
  }

  setFlag(f: string): this {
    this.flag = f
    if (f === 'green') this.sectorFlags = ['green', 'green', 'green']
    return this
  }

  /** Raise a local flag in one sector for a few seconds. */
  localFlag(sector: number, kind = 'yellow', seconds = 6): this {
    this.incidents.push({ sector, kind, ttl: seconds })
    return this
  }

  _raiseIncident(st: RaceCarState, kind: string): void {
    const sector = this.circuit.sectorOf(this.cars[st.index].vehicle.trackS)
    const live = this.incidents.find(
      (i) => i.sector === sector && i.by === st.index,
    )
    if (live) {
      live.ttl = Math.max(live.ttl, 4)
      live.kind = kind
      return
    }
    this.incidents.push({ sector, kind, ttl: 6, by: st.index })
    this._say(
      kind === 'double' ? 'flagDoubleYellow' : 'flagYellow',
      tf('msgIncidentSector', { n: sector + 1 }),
      'warn',
    )
  }

  _updateFlags(dt: number): void {
    for (let i = this.incidents.length - 1; i >= 0; i--) {
      this.incidents[i].ttl -= dt
      if (this.incidents[i].ttl <= 0) this.incidents.splice(i, 1)
    }
    const next = ['green', 'green', 'green']
    for (const inc of this.incidents) {
      const cur = next[inc.sector]
      if (inc.kind === 'double' || cur === 'double') next[inc.sector] = 'double'
      else next[inc.sector] = 'yellow'
    }
    // A stopped car anywhere on the racing surface is a double yellow.
    for (const st of this.state) {
      if (st.retired && !st.out) {
        const sec = this.circuit.sectorOf(this.cars[st.index].vehicle.trackS)
        next[sec] = 'double'
      }
    }
    this.sectorFlags = next

    // Blue flags: a car about to be lapped, within two seconds of the leader of
    // the class ahead on the road.
    if (this.sessionType === 'race' && this.phase === 'green') {
      this._updateBlueFlags()
    } else if (this.sessionType !== 'race') {
      // In practice / qualifying a car on a flying lap gets blue-flagged past.
      this._updateBlueFlags(true)
    }

    if (this.phase === 'red') this.flag = 'red'
    else if (this.phase === 'finished' || this.phase === 'classified')
      this.flag = 'chequered'
    else if (this.safetyCar.active) this.flag = 'sc'
    else if (this.vsc.active) this.flag = 'vsc'
    else if (next.includes('double')) this.flag = 'double'
    else if (next.includes('yellow')) this.flag = 'yellow'
    else this.flag = 'green'
  }

  /** Blue flags. In the race, a car at least one lap up within ~1.5 s gets flagged; in practice and qualifying, whoever is not on a hot lap when one arrives behind them does. */
  _updateBlueFlags(quali = false) {
    const L = this.circuit.length
    const list = this.standings
    for (const st of list) st.blue = false

    const live = list.filter((s) => !s.out && !s.retired && !s.pit)
    const hot = (s: RaceCarState): boolean =>
      this.cars[s.index].vehicle.speed > 42 && s.lapValid && s.timingArmed

    for (const slow of live) {
      const vSlow = this.cars[slow.index].vehicle
      for (const fast of live) {
        if (fast === slow) continue
        // The forward distance from the lapped car to the car catching it is
        // meaningless; we want how far BEHIND `slow` the faster car is.
        const behind = forwardDelta(
          this.cars[fast.index].vehicle.trackS,
          vSlow.trackS,
          L,
        )
        if (behind > 110 || behind < 0.5) continue
        const closingTime = behind / Math.max(22, vSlow.speed)
        if (closingTime > 1.6) continue
        if (quali) {
          if (hot(fast) && !hot(slow)) {
            slow.blue = true
            break
          }
        } else if (fast.progress - slow.progress >= L * 0.98) {
          slow.blue = true
          break
        }
      }
    }
    for (const st of this.state) {
      const ai = this.cars[st.index].ai
      if (ai) ai.blueFlag = st.blue
    }
  }

  /** Red flag: stop the session, freeze the field, wait for the restart. */
  throwRedFlag(reason = 'reasonIncident'): this {
    if (this.phase === 'red') return this
    this._prePhase = this.phase
    this.phase = 'red'
    this.flag = 'red'
    this._redTimer = 8
    this.banner = 'flagRed'
    this._say('flagRed', tf('msgStopped', { reason: t(reason) }), 'danger')
    return this
  }

  _updateRedFlag(dt: number): void {
    this._redTimer = this._redTimer! - dt
    for (const c of this.cars) {
      const st = this.state[c.index]
      if (st.out || st.retired) continue
      const v = c.vehicle
      const cap = 18
      if (v.speed > cap) this._capSpeed(v, cap)
      if (c.ai) c.ai.blueFlag = true
    }
    if (this._redTimer! <= 0) this.resumeFromRed()
  }

  resumeFromRed(): this {
    if (this.phase !== 'red') return this
    for (const c of this.cars) if (c.ai) c.ai.blueFlag = false
    if (this.sessionType === 'race') {
      this.gridOrder = this.standings
        .filter((s) => !s.retired && !s.out)
        .map((s) => s.index)
      // The restart order is the order they were running in — never re-seeded.
      this._stageGrid({ formation: false, seedGrid: false })
    } else {
      this.phase = 'running'
      this.flag = 'green'
    }
    this._say('flagGreen', 'msgSessionResumed', 'ok')
    return this
  }

  deployVSC(seconds = 25): this {
    if (this.safetyCar.active) return this
    this.vsc = { active: true, timer: seconds, ending: 0 }
    this._say('virtualSafetyCar', 'msgVscDeployed', 'warn')
    return this
  }

  endVSC(): this {
    if (!this.vsc.active) return this
    this.vsc.ending = 3
    return this
  }

  deploySafetyCar(laps = 2): this | undefined {
    if (this.sessionType !== 'race') return this
    this.vsc.active = false
    this.safetyCar = {
      active: true,
      phase: 'bunching',
      timer: 0,
      lapsLeft: laps,
    }
    this._say('safetyCar', 'msgSafetyCarDeployed', 'warn')
    return this
  }

  endSafetyCar(): this | undefined {
    if (!this.safetyCar.active) return this
    this.safetyCar.phase = 'in'
    this.safetyCar.timer = 0
    this._say('safetyCarIn', 'msgSafetyCarInLap', 'ok')
    return this
  }

  /** Bunching is a closing-rate controller, not a teleport: the leader holds the safety-car delta and everyone behind targets a fixed gap, so the queue forms over ten or fifteen seconds. */
  _updateSafetyCar(dt: number): void {
    const sc = this.safetyCar
    const vsc = this.vsc

    if (vsc.active) {
      vsc.timer -= dt
      if (vsc.ending! > 0) {
        vsc.ending = vsc.ending! - dt
        if (vsc.ending! <= 0) {
          vsc.active = false
          this._restorePace()
          this._say('flagGreen', 'msgVscEnding', 'ok')
          // MUST return: falling through re-applied `_scalePace(VSC_PACE)` on
          // this frame, re-capturing the restored pace as the new baseline and
          // pegging the field at 62% of racing pace.
          return
        }
      } else if (vsc.timer <= 0) this.endVSC()
      const cap = SC_SPEED * 1.35
      for (const c of this.cars) {
        const st = this.state[c.index]
        if (st.out || st.retired || st.pit) continue
        if (c.ai) this._scalePace(c.ai, VSC_PACE)
        this._capSpeed(c.vehicle, cap)
      }
      return
    }

    if (!sc.active) return
    sc.timer += dt

    const order = this.standings.filter((s) => !s.out && !s.retired && !s.pit)
    let aheadProgress = null
    for (let i = 0; i < order.length; i++) {
      const st = order[i]
      const car = this.cars[st.index]
      const v = car.vehicle
      let cap
      if (i === 0) {
        cap = SC_SPEED
      } else {
        const gap = aheadProgress! - st.progress // metres
        const err = gap - SC_GAP
        cap = clamp(SC_SPEED + err * 0.55, 8, SC_SPEED * 1.9)
      }
      if (sc.phase === 'in' && i === 0) cap = SC_SPEED * 1.15
      if (car.ai) this._scalePace(car.ai, clamp(cap / 62, 0.18, 0.95))
      this._capSpeed(v, cap)
      aheadProgress = st.progress
    }

    if (sc.phase === 'bunching') {
      const spread =
        order.length > 1
          ? order[0].progress - order[order.length - 1].progress
          : 0
      if (sc.timer > 8 && spread < SC_GAP * order.length * 1.35) {
        sc.phase = 'queued'
        sc.timer = 0
        this._say('safetyCar', 'msgFieldBunched')
      }
    } else if (sc.phase === 'queued') {
      if (sc.timer > 14) this.endSafetyCar()
    } else if (sc.phase === 'in') {
      if (sc.timer > 6) {
        sc.active = false
        this._restorePace()
        this.flag = 'green'
        this._say('flagGreen', 'msgSafetyCarResumes', 'ok')
      }
    }
  }

  _scalePace(ai: RaceCarAi, factor: number): void {
    if (!ai.persona) return
    ai.persona._racePace = ai.persona._racePace ?? ai.persona.paceScale
    ai.persona.paceScale = ai.persona._racePace * factor
  }

  _restorePace() {
    for (const c of this.cars) {
      const p = c.ai?.persona
      if (p && p._racePace != null) {
        p.paceScale = p._racePace
        p._racePace = null
      }
    }
  }

  /** Scale the body velocity down to `cap` without upsetting the attitude. `Vehicle.speed` is a getter over (u, v), so scaling those is the only way to slow a car from outside the tyre model. */
  _capSpeed(v: RaceVehicle, cap: number): void {
    const sp = Math.hypot(v.u, v.v)
    if (sp <= cap || sp < 1e-3) return
    const k = cap / sp
    v.u *= k
    v.v *= k
  }

  /** The car immediately in front on the road — what a DRS detection loop measures against, so it counts lapped traffic, not just the next name up the timing screen. */
  _carAheadOnRoad(
    st: RaceCarState,
  ): { st: RaceCarState; distance: number } | null {
    const L = this.circuit.length
    const s = this.cars[st.index].vehicle.trackS
    let best = null,
      bestD = Infinity
    for (const other of this.state) {
      if (other === st || other.out || other.retired || other.pit) continue
      const d = forwardDelta(s, this.cars[other.index].vehicle.trackS, L)
      if (d > 0.5 && d < bestD) {
        bestD = d
        best = other
      }
    }
    return best ? { st: best, distance: bestD } : null
  }

  /** A car has crossed the detection loop for zone `z`. Latch the entitlement: it holds for that zone only and is re-decided at every detection point. */
  _armDRS(st: RaceCarState, z: number): void {
    if (this.sessionType !== 'race') {
      st.drsArmed = z
      return
    }
    const ahead = this._carAheadOnRoad(st)
    if (!ahead) {
      st.drsArmed = -1
      return
    }
    const va = this.cars[st.index].vehicle.speed
    const vb = this.cars[ahead.st.index].vehicle.speed
    const gap = ahead.distance / Math.max(30, (va + vb) * 0.5)
    st.drsArmed = gap < DRS_WINDOW ? z : -1
    st.drsDetectGap = gap
  }

  /** DRS is enabled from lap 3, disabled under yellow/SC/VSC, and usable only in the zone granted at the preceding detection point. */
  _updateDRS(): void {
    const leader = this.standings[0]
    const raceLap = leader?.lapsDone ?? 0
    const armed =
      this.sessionType === 'race'
        ? this.phase === 'green' && raceLap >= 2
        : this.phase === 'running'
    const blocked =
      this.safetyCar.active ||
      this.vsc.active ||
      this.flag === 'yellow' ||
      this.flag === 'double' ||
      this.flag === 'red'
    this.drsEnabled = armed && !blocked
    if (this.field) this.field.drsEnabled = this.drsEnabled

    const zones = this.circuit.drsZones
    for (const st of this.state) {
      if (st.out || st.retired) continue
      const v = this.cars[st.index].vehicle
      const zone = this.circuit.drsZoneAt(v.trackS)
      const z = zone ? zones.indexOf(zone) : -1
      st.drs = this.drsEnabled && z >= 0 && st.drsArmed === z && !st.pit
      v.drsAvailable = st.drs
      if (!st.drs) v.drsActive = false
      // A timing tower's DRS pill means the flap is OPEN, not that the driver
      // is entitled to open it.
      st.drsOpen =
        st.drs &&
        ((v.telemetry?.drs ?? v.controls?.drs ?? 0) as unknown as number) > 0.5
    }
  }

  _syncStrategy(): void {
    const laps = Math.max(1, this.totalLaps)
    // Fuel is a *load*, 0–103 units: a full tank covers the race distance plus
    // a small reserve.
    const ref = this._reference()
    this._fuelPerLap = 103 / (laps + 0.8)
    this._fuelBurnRate = this._fuelPerLap / Math.max(45, ref?.lap ?? 90)
    this._fuelKgPerUnit = (laps * 1.85) / 103

    const startRng = makeRng(hashSeed(`start:${this.sessionType}:${laps}`))
    for (const st of this.state) {
      const car = this.cars[st.index]
      const isRace = this.sessionType === 'race'
      st.fuelStart = isRace ? 103 : 62
      st.fuel = st.fuelStart
      st.compound = isRace
        ? this._startingCompound(st, laps, startRng)
        : (car.compound ?? car.ai?.compound ?? 'soft')
      st.tyreFittedLap = 0
      st.tyreLife = 1
      st.pitStops = 0
      st.plan = this._buildStrategy(st, laps)
      this._applyCompound(st, st.compound, false)
      car.vehicle.tyreWear = [0, 0, 0, 0]
    }
  }

  /** What a driver starts the race on. Taking the entry list's compound gave a grid stratified in blocks (eight softs, eight mediums, four hards); a real grid correlates with qualifying without being sorted by it. Weather overrides. */
  _startingCompound(st: RaceCarState, laps: number, rng: Rng): TyreCompound {
    const wet = this.weather?.wetness ?? 0
    if (wet > 0.55) return 'wet'
    if (wet > 0.22) return 'inter'
    const slot = Math.max(0, this.gridOrder.indexOf(st.index))
    const front = slot / Math.max(1, this.gridOrder.length - 1) // 0 = pole
    const r = rng()
    // A short race is a sprint: almost everyone starts on the softest thing
    // that will last, and the strategy spread collapses.
    if (laps <= 8) return r < 0.72 ? 'soft' : 'medium'
    // The aggressive option's chance falls and the long option's rises down the
    // grid, but neither reaches zero, so no contiguous compound block forms.
    const pSoft = lerp(0.34, 0.14, front)
    const pHard = lerp(0.08, 0.42, front)
    if (r < pSoft) return 'soft'
    if (r > 1 - pHard) return 'hard'
    return 'medium'
  }

  _buildStrategy(st: RaceCarState, laps: number): StrategyPlan {
    const start = st.compound
    const wet = (this.weather?.wetness ?? 0) > 0.35
    if (wet)
      return { stops: [{ lap: Math.round(laps * 0.5), compound: 'inter' }] }
    const stops = laps > 26 ? 2 : 1
    // Two-stoppers go softer as the fuel comes off; a one-stopper takes the
    // compound that will see the flag. Nobody starts and finishes on the same.
    const ladder: TyreCompound[] =
      start === 'soft'
        ? ['medium', 'hard']
        : start === 'hard'
          ? ['medium', 'soft']
          : ['hard', 'soft']
    const plan: StrategyStop[] = []
    for (let i = 1; i <= stops; i++) {
      const lap = Math.round((laps * i) / (stops + 1) + (this.rng() - 0.5) * 3)
      const compound: TyreCompound =
        stops === 1 ? (laps - lap < 16 ? 'soft' : ladder[0]) : ladder[i - 1]
      plan.push({ lap: clamp(lap, 4, laps - 2), compound })
    }
    return { stops: plan }
  }

  _applyCompound(st: RaceCarState, compound: TyreCompound, refit = true): void {
    const car = this.cars[st.index]
    st.compound = compound
    car.compound = compound
    car.model?.wheels?.setCompound?.(compound)
    const d = DIFFICULTIES[this.difficulty] ?? DIFFICULTIES.pro
    const cfg = car.vehicle.cfg
    cfg.tyreWearRate =
      (cfg._baseWear ?? cfg.tyreWearRate) *
      TYRES[compound].wear *
      (st.index === this.playerIndex ? d.wear : 1)
    if (refit) {
      car.vehicle.tyreWear = [0, 0, 0, 0]
      st.tyreFittedLap = st.lapsDone
      st.tyreLife = 1
      car.ai?.fitTyres?.(DRY_COMPOUNDS.includes(compound) ? compound : 'medium')
    }
  }

  _updateStrategy(dt: number): void {
    const d = DIFFICULTIES[this.difficulty] ?? DIFFICULTIES.pro
    const racing = this.phase === 'green' || this.phase === 'running'
    for (const st of this.state) {
      const car = this.cars[st.index]
      const v = car.vehicle
      if (st.out || st.retired) continue

      // Tyre life from the physics' own wear, scaled by what the compound can take.
      const w = v.tyreWear
      const mean = (w[0] + w[1] + w[2] + w[3]) * 0.25
      st.tyreLife = clamp(1 - mean / TYRES[st.compound].life, 0.05, 1)
      if (car.ai)
        car.ai.tyreLife = clamp(
          Math.min(car.ai.tyreLife as number, st.tyreLife + 0.06),
          0.12,
          1,
        )

      // Fuel: the burn is dominated by throttle, normalised so an average lap
      // costs exactly one lap's worth of the load.
      if (racing && !st.pit && this._fuelBurnRate) {
        const throttle = v.controls.throttle ?? 0
        const mix = (0.34 + 0.82 * throttle) / 1.0
        const lean = st.index === this.playerIndex ? d.fuel : 1
        st.fuel = Math.max(0, st.fuel - this._fuelBurnRate * mix * lean * dt)
      }
      // ...and the car gets lighter for it. `cfg.mass` is the mid-stint mass,
      // so the correction is centred on half a tank and the static corner loads
      // re-derived.
      st._massTimer = (st._massTimer ?? 0) + dt
      if (st._massTimer! > 1.0) {
        st._massTimer = 0
        const cfg = v.cfg
        const kg =
          (st.fuel - st.fuelStart * 0.5) * (this._fuelKgPerUnit ?? 0.45)
        const want = cfg._baseMass! + clamp(kg, -60, 60)
        if (Math.abs(want - cfg.mass) > 0.8) {
          cfg.mass = want
          v._deriveGeometry?.()
        }
      }
      // Keep the compound in step with the field's own pit stops.
      if (car.ai && car.compound && car.compound !== st.compound) {
        st.compound = car.compound
        st.tyreFittedLap = st.lapsDone
        st.pitStops++
      }

      const tel = v.telemetry
      if (tel) {
        // `st.fuel` is a 0–103 LOAD, not a mass — publishing it as `fuelKg` put
        // "103.0 KG" on a dashboard whose tank the mass model values at ~44 kg.
        // Both are published under names that mean it.
        const fuelPerLap = this._fuelPerLap ?? 0
        tel.fuelLoad = st.fuel
        tel.fuelKg = st.fuel * (this._fuelKgPerUnit ?? 0.45)
        tel.fuelLaps = fuelPerLap > 0 ? st.fuel / fuelPerLap : NaN
        tel.fuelLapsMargin =
          fuelPerLap > 0
            ? st.fuel / fuelPerLap - Math.max(0, this.totalLaps - st.lapsDone)
            : NaN
        tel.compound = st.compound
        tel.tyreAge = st.tyreAge
        tel.tyreLife = st.tyreLife
      }

      if (
        car.ai &&
        this.sessionType === 'race' &&
        racing &&
        !st.pit &&
        !this.capturing
      ) {
        const next = st.plan?.stops?.[st.pitStops]
        const worn = st.tyreLife < 0.3
        if (
          next &&
          (st.lapsDone >= next.lap || worn) &&
          st.lapsDone < this.totalLaps - 1
        ) {
          car.ai.pitRequested = true
        }
      }
    }
  }

  /** Ask for a stop next time round. `index` defaults to the player. */
  requestPit(
    index = this.playerIndex,
    opts: { compound?: TyreCompound } = {},
  ): this {
    const st = this.state[index]
    if (!st || st.pit || st.retired) return this
    st.pitRequested = true
    st.pitCompound = opts.compound ?? this._pickCompound(st)
    const car = this.cars[index]
    if (car.ai) car.ai.pitRequested = true
    if (index === this.playerIndex)
      this._say(
        'boxBox',
        tf('msgPitCall', {
          tyre: t(TYRES[st.pitCompound].labelKey),
        }),
        'ok',
      )
    return this
  }

  cancelPit(index = this.playerIndex): this {
    const st = this.state[index]
    if (st) {
      st.pitRequested = false
      const c = this.cars[index]
      if (c.ai) c.ai.pitRequested = false
    }
    return this
  }

  _pickCompound(st: RaceCarState): TyreCompound {
    const wet = this.weather?.wetness ?? 0
    if (wet > 0.6) return 'wet'
    if (wet > 0.25) return 'inter'
    const next = st.plan?.stops?.[st.pitStops]
    if (next) return next.compound
    const left = this.totalLaps - st.lapsDone
    return left < 14 ? 'soft' : left < 30 ? 'medium' : 'hard'
  }

  /** The player stop. Opponents use `OpponentField._stepPit`; the player gets a real pit box, the limiter, a jacked-up stop and wheels coming off the car. */
  _updatePits(dt: number): void {
    const c = this.circuit
    const L = c.length
    const hw = c.halfWidth
    const entryS = c.wrapS(-330)
    const exitS = c.wrapS(210)

    for (const st of this.state) {
      const car = this.cars[st.index]
      if (car.ai) {
        st.pit = !!car.inPit
        continue
      } // the field owns AI stops
      const v = car.vehicle

      // Manual pit-lane speeding, when the player drives the lane themselves.
      if (
        !st.pitState &&
        v.trackLateral < -(hw + 3) &&
        this._inPitWindow(v.trackS)
      ) {
        if (v.speed > PIT_SPEED_LIMIT + 1.2 && !st.speedFlag) {
          st.speedFlag = true
          this.addPenalty(st.index, 5, 'penaltyPitLaneSpeeding')
        }
      } else if (v.trackLateral > -(hw + 2)) st.speedFlag = false

      // Arm the stop when we reach the entry.
      if (st.pitRequested && !st.pitState && !st.retired) {
        const d = forwardDelta(v.trackS, entryS, L)
        if (d < Math.max(20, v.speed * 0.9)) {
          st.pitState = {
            phase: 'in',
            s: v.trackS,
            lat: v.trackLateral,
            laneLat: -(hw + 8.5),
            boxS: c.wrapS(-150 + Math.floor(st.index / 2) * 15),
            exitS,
            speed: v.speed,
            hold: 2.35 + this.rng() * 0.5,
            work: 0,
            lift: 0,
            wheelOff: 0,
            compound: st.pitCompound ?? this._pickCompound(st),
            penaltyHold: Math.max(0, st.penalty - st.penaltyServed),
            t: 0,
          }
          st.pit = true
          st.pitRequested = false
          this._say('pitEntry', 'msgPitLimiter')
        }
      }

      if (st.pitState) this._stepPlayerPit(car, st, dt)
    }
  }

  _inPitWindow(s: number): boolean {
    const c = this.circuit
    const from = c.wrapS(-430),
      to = c.wrapS(250)
    return from < to ? s >= from && s <= to : s >= from || s <= to
  }

  _stepPlayerPit(car: RaceCar, st: RaceCarState, dt: number): void {
    const c = this.circuit
    const L = c.length
    const p = st.pitState!
    const v = car.vehicle
    p.t += dt
    const distTo = (target: number): number => wrapDelta(p.s, target, L)

    if (p.phase === 'in') {
      const d = distTo(p.boxS)
      const brakeZone = d < 55
      p.speed = lerp(
        p.speed,
        brakeZone ? PIT_SPEED_LIMIT : Math.max(PIT_SPEED_LIMIT, 40),
        1 - Math.exp(-dt * 2.0),
      )
      p.lat = lerp(p.lat, p.laneLat, 1 - Math.exp(-dt * (d > 60 ? 0.7 : 2.2)))
      if (d < 9) p.phase = 'brake'
    } else if (p.phase === 'brake') {
      p.speed = Math.max(0, p.speed - 13 * dt)
      p.lat = lerp(p.lat, p.laneLat + 1.7, 1 - Math.exp(-dt * 3.5))
      if (p.speed <= 0.06 || distTo(p.boxS) < 0.4) {
        p.speed = 0
        p.phase = 'stop'
        p.work = 0
      }
    } else if (p.phase === 'stop') {
      p.speed = 0
      p.work += dt
      const total = p.hold + p.penaltyHold
      // Jack up (0.15–0.5 s), wheels off (0.5–1.4 s), wheels on, drop.
      const w = p.work
      p.lift =
        clamp((w - 0.12) / 0.3, 0, 1) *
        clamp((total - 0.45 - w) / 0.3, 0, 1) *
        0.075
      p.wheelOff =
        clamp((w - 0.32) / 0.22, 0, 1) * clamp((total - 0.85 - w) / 0.26, 0, 1)
      if (!p.fitted && w > total * 0.55) {
        p.fitted = true
        this._applyCompound(st, p.compound, true)
        st.pitStops++
        if (p.penaltyHold > 0) {
          st.penaltyServed += p.penaltyHold
          this._say(
            'penaltyServed',
            tf('msgPenaltyServedText', { n: p.penaltyHold.toFixed(0) }),
            'ok',
          )
        }
      }
      if (w > total) {
        p.phase = 'out'
        st.pitTime = w
        this._say('pitExit', tf('msgPitStop', { n: w.toFixed(2) }), 'ok')
      }
    } else if (p.phase === 'out') {
      p.speed = Math.min(PIT_SPEED_LIMIT, p.speed + 8.5 * dt)
      p.lat = lerp(p.lat, p.laneLat, 1 - Math.exp(-dt * 2.4))
      p.lift = Math.max(0, p.lift - dt * 0.4)
      p.wheelOff = 0
      if (
        wrapDelta(p.s, p.exitS, L) < 0.5 &&
        wrapDelta(p.s, p.exitS, L) > -30
      ) {
        // Hand the car back to physics on the pit-exit line.
        v.reset({
          s: p.s,
          lateral: -(c.halfWidth - 1.9),
          speed: PIT_SPEED_LIMIT,
        })
        st.pitState = null
        st.pit = false
        this._setWheelOffset(car, 0)
        return
      }
    }

    p.s = c.wrapS(p.s + p.speed * dt)
    this._kinematic(car, p.s, p.lat, p.speed, dt, p.lift)
    this._setWheelOffset(car, p.wheelOff)
  }

  /** Pull the wheels off their uprights during a stop (visual only). */
  _setWheelOffset(car: RaceCar, t: number): void {
    const set = car.model?.wheels?.wheels
    if (!set) return
    if (car._wheelOff === t) return
    car._wheelOff = t
    for (let i = 0; i < set.length; i++) {
      const g = set[i].spinGroup
      if (!g) continue
      g.position.x = (i % 2 === 0 ? -1 : 1) * t * 0.42
    }
  }

  addPenalty(index: number, seconds: number, reason = 'penalty'): this {
    const st = this.state[index]
    if (!st) return this
    st.penalty += seconds
    st.penalties.push({ seconds, reason, lap: st.lapsDone + 1 })
    this._say('penalty', `${st.code} — ${seconds}s, ${t(reason)}`, 'danger')
    return this
  }

  _checkRaceFinish(car: RaceCar, st: RaceCarState, tCross: number): void {
    if (this.phase === 'classified') return
    const done = st.lapsDone
    if (done >= this.totalLaps && !st.finished) {
      st.finished = true
      st.finishTime = tCross
      if (this.leaderFinishTime === Infinity) {
        this.leaderFinishTime = tCross
        this.phase = 'finished'
        this.flag = 'chequered'
        this.banner = 'chequeredFlag'
        this._say('chequeredFlag', tf('msgWinner', { code: st.code }), 'ok')
        // Everyone still running is on their last lap.
      }
      if (car.ai) this._scalePace(car.ai, 0.72)
    }
    const running = this.state.filter((s) => !s.out && !s.retired)
    if (this.phase === 'finished' && running.every((s) => s.finished))
      this._classify()
    if (this.phase === 'finished' && this.time - this.leaderFinishTime > 120)
      this._classify()
  }

  _classify(): ClassificationRow[] {
    if (this.classification) return this.classification
    this.phase = 'classified'
    this.classification = this.classify()
    this.frontEnd?.onSessionEnd(this.classification)
    return this.classification
  }

  /** Official classification. Race: laps completed then finishing time, penalties added to elapsed time. Qualifying / practice: by best lap. */
  classify(): ClassificationRow[] {
    const race = this.sessionType === 'race'
    const rows: ClassificationRow[] = (
      this.def.solo ? [this.state[this.playerIndex]] : this.state
    ).map((st) => {
      const outstanding = Math.max(0, st.penalty - st.penaltyServed)
      const elapsed = st.finished
        ? st.finishTime - this.raceStart + outstanding
        : Infinity
      return {
        index: st.index,
        code: st.code,
        name: st.name,
        number: st.number,
        team: st.team,
        colour: st.colour,
        grid: st.grid,
        laps: st.lapsDone,
        best: st.bestLap,
        elapsed,
        penalty: outstanding,
        retired: st.retired,
        out: st.out,
        stops: st.pitStops,
        compound: st.compound,
        warnings: st.warnings,
      }
    })

    if (race) {
      rows.sort((a, b) => {
        if (a.retired !== b.retired) return a.retired ? 1 : -1
        if (a.laps !== b.laps) return b.laps - a.laps
        if (isFinite(a.elapsed) || isFinite(b.elapsed))
          return a.elapsed - b.elapsed
        return this.state[a.index].progress > this.state[b.index].progress
          ? -1
          : 1
      })
    } else {
      rows.sort((a, b) =>
        a.best === b.best ? a.index - b.index : a.best - b.best,
      )
    }

    const leader = rows[0]
    rows.forEach((r, i) => {
      r.position = i + 1
      const down = Math.max(0, leader.laps - r.laps)
      // A gap is only a time when BOTH cars have one — subtracting two
      // Infinities (a field that never took the flag) put a literal "+NaN" in
      // every row.
      const timed = isFinite(r.elapsed) && isFinite(leader.elapsed)
      r.gap =
        i === 0
          ? 0
          : race
            ? down > 0
              ? -down
              : timed
                ? r.elapsed - leader.elapsed
                : NaN
            : r.best - leader.best
      r.timeText = race
        ? i === 0
          ? formatRaceTime(r.elapsed)
          : down > 0
            ? `+${down} LAP${down > 1 ? 'S' : ''}`
            : timed
              ? `+${(r.elapsed - leader.elapsed).toFixed(3)}`
              : '--'
        : formatLapTime(r.best)
      if (r.retired) r.timeText = 'DNF'
      if (r.out && !isFinite(r.best)) r.timeText = 'NO TIME'
      r.points = race && !r.retired && i < POINTS.length ? POINTS[i] : 0
      r.bestText = formatLapTime(r.best)
    })
    if (race && this.fastestLap) {
      const fl = rows.find((r) => r.index === this.fastestLap!.index)
      if (fl && fl.position! <= 10 && !fl.retired) {
        fl.points! += FASTEST_LAP_POINT
        fl.fastest = true
      } else if (fl) fl.fastest = true
    }
    for (const r of rows) this.state[r.index].points += r.points!

    if (this.sessionType.startsWith('q')) this._applyQualifyingResult(rows)
    else if (race) this.gridOrder = rows.map((r) => r.index)
    return rows
  }

  /** Qualifying knockout: the slowest `drop` cars are eliminated and take the back rows; the rest go through. */
  _applyQualifyingResult(rows: ClassificationRow[]): void {
    const live = rows.filter((r) => !this.eliminated.has(r.index))
    const drop = this.def.drop
    const knocked = drop > 0 ? live.slice(live.length - drop) : []
    for (const r of knocked) this.eliminated.add(r.index)
    // Grid: survivors in this session's order, then eliminated groups in
    // knock-out order.
    const survivors = live
      .filter((r) => !this.eliminated.has(r.index))
      .map((r) => r.index)
    const knockedNow = knocked.map((r) => r.index)
    const previouslyOut = this.gridOrder.filter(
      (i) => this.eliminated.has(i) && !knockedNow.includes(i),
    )
    this.gridOrder = [...survivors, ...knockedNow, ...previouslyOut]
    this.qualifyingResult = rows
  }

  retire(index: number, reason = 'reasonRetired'): this {
    const st = this.state[index]
    if (!st || st.retired) return this
    st.retired = true
    st.drs = st.drsOpen = false
    this.cars[index].vehicle.drsActive = this.cars[index].vehicle.drsAvailable =
      false
    this._syncActive()
    st.retireReason = reason
    // Park it where it expired, pulled toward the barrier and off the racing
    // line — which is what makes the local double yellow honest.
    const v = this.cars[index]?.vehicle
    if (v && st.parkS == null) {
      st.parkS = v.trackS
      const side = Math.sign(v.trackLateral) || 1
      st.parkLat = side * (this.circuit.halfWidth + 1.6)
    }
    this._say(
      'retirement',
      tf('msgRetirement', { code: st.code, reason: t(reason) }),
      'danger',
    )
    return this
  }

  _updateSessionClock(dt: number): void {
    if (!this.def.timed || this.phase === 'classified') return
    if (this.phase !== 'running') return
    this.sessionRemaining = Math.max(0, this.sessionRemaining - dt)
    if (this.sessionRemaining > 0) return
    // The flag falls, but a car already on a lap gets to finish it.
    this.flag = 'chequered'
    this.banner = 'chequeredFlag'
    this._chequeredHold = (this._chequeredHold ?? 100) - dt
    const stillRunning = this.state.some(
      (s) =>
        !s.out &&
        !s.retired &&
        this.circuit.sectorOf(this.cars[s.index].vehicle.trackS) > 0,
    )
    if (!stillRunning || this._chequeredHold <= 0) {
      this.phase = 'finished'
      this._classify()
    }
  }

  /** Bank (progress, time) at 30 Hz. `progress` is monotonic, so the ring is sorted. */
  _pushTrace(st: RaceCarState): void {
    const tr = st.trace
    if (this.time - tr.last < TRACE_DT) return
    tr.last = this.time
    tr.head = (tr.head + 1) % TRACE_N
    tr.p[tr.head] = st.progress
    tr.t[tr.head] = this.time
    if (tr.count < TRACE_N) tr.count++
  }

  /** When was `st` at monotonic distance `p`? A gap is `now - _traceTimeAt(carAhead, myProgress)`; the ring is sorted, so it is a binary search interpolated to a millisecond. NaN when the trace does not reach back that far — callers fall back to metres. */
  _traceTimeAt(st: RaceCarState, p: number): number {
    const tr = st.trace
    const n = tr.count
    if (n < 2) return NaN
    const at = (k: number): number => (tr.head - k + TRACE_N * 2) % TRACE_N
    // k counts backwards in time, so p[at(k)] DECREASES as k grows.
    if (tr.p[at(0)] <= p) return tr.t[at(0)] // ahead of the newest sample
    if (tr.p[at(n - 1)] > p) return NaN // older than the ring holds
    let lo = 0,
      hi = n - 1 // p[at(lo)] > p >= p[at(hi)]
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (tr.p[at(mid)] > p) lo = mid
      else hi = mid
    }
    const a = at(hi),
      b = at(lo) // p[a] <= p < p[b]
    const span = tr.p[b] - tr.p[a]
    const f = span > 1e-6 ? (p - tr.p[a]) / span : 0
    return tr.t[a] + (tr.t[b] - tr.t[a]) * f
  }

  /** Seconds `behind` is adrift of `ahead`, right now. The trace is the truth; when it cannot answer (first seconds of a session, straight after a restage) fall back to metres over the *pair* mean speed, which does not jitter as one of the two brakes. */
  _gapBetween(ahead: RaceCarState, behind: RaceCarState): number {
    const t = this._traceTimeAt(ahead, behind.progress)
    if (isFinite(t)) return Math.max(0, this.time - t)
    const d = ahead.progress - behind.progress
    // REFERENCE-LAP FALLBACK. Metres divided by a speed is wrong by 2x between
    // a hairpin and a straight and is not monotonic in progress, so a staged
    // field reported the SAME gap for three cars. Integrating 1/v along the
    // circuit is the honest conversion.
    const ref = this._reference()
    const L = this.circuit.length
    if (ref && d >= 0) {
      const sA = this.cars[ahead.index].vehicle.trackS
      const sB = this.cars[behind.index].vehicle.trackS
      const within = (((sA - sB) % L) + L) % L
      const laps = Math.max(0, Math.round((d - within) / L))
      let dt = ref.timeAt(sA) - ref.timeAt(sB)
      if (dt < 0) dt += ref.lap
      return Math.max(0, dt + laps * ref.lap)
    }
    const va = this.cars[ahead.index].vehicle.speed
    const vb = this.cars[behind.index].vehicle.speed
    return Math.max(0, d / Math.max(22, (va + vb) * 0.5))
  }

  /** Rank the field and produce the gap to the leader and the interval to the car in front. Both come from the timing trace — the time the car ahead stood where this car is now — which is stable through a braking zone where metres/speed swings by tenths. */
  _rank(): void {
    const race = this.sessionType === 'race'
    const list = this.standings
    list.length = 0
    if (this.def.solo) list.push(this.state[this.playerIndex])
    else list.push(...this.state)

    if (
      race ||
      this.phase === 'formation' ||
      this.phase === 'countdown' ||
      this.phase === 'grid'
    ) {
      list.sort((a, b) => {
        if (a.retired !== b.retired) return a.retired ? 1 : -1
        if (a.finished !== b.finished) return a.finished ? -1 : 1
        if (a.finished && b.finished) return a.finishTime - b.finishTime
        return b.progress - a.progress
      })
    } else {
      list.sort((a, b) => {
        if (a.out !== b.out) return a.out ? 1 : -1
        const ab = isFinite(a.bestLap) ? a.bestLap : Infinity
        const bb = isFinite(b.bestLap) ? b.bestLap : Infinity
        if (ab !== bb) return ab - bb
        return a.index - b.index
      })
    }

    const leader = list[0]
    for (let i = 0; i < list.length; i++) {
      const st = list[i]
      st.position = this.cars[st.index].position = i + 1
      if (race || this.phase !== 'running') {
        const dd = leader.progress - st.progress
        st.lapped = dd > this.circuit.length * 0.98
        if (i === 0) {
          st.gap = 0
          st.interval = 0
        } else {
          // The gap to the leader is measured; the interval is its first
          // difference, which is what makes the tower telescope — the intervals
          // sum to the gap. `max` with the car ahead guards the frame where a
          // pass completes and two lookups cross over.
          st.gap = Math.max(this._gapBetween(leader, st), list[i - 1].gap)
          st.interval = st.gap - list[i - 1].gap
        }
        if (st.lapped)
          st.gapText = `+${Math.floor(dd / this.circuit.length)} LAP`
        else st.gapText = i === 0 ? 'leader' : formatGap(st.gap)
      } else {
        st.gap =
          i === 0
            ? 0
            : isFinite(st.bestLap) && isFinite(leader.bestLap)
              ? st.bestLap - leader.bestLap
              : NaN
        st.interval =
          i === 0
            ? 0
            : isFinite(st.bestLap) && isFinite(list[i - 1].bestLap)
              ? st.bestLap - list[i - 1].bestLap
              : NaN
        st.gapText =
          i === 0
            ? isFinite(st.bestLap)
              ? formatLapTime(st.bestLap)
              : 'NO TIME'
            : isFinite(st.gap)
              ? `+${st.gap.toFixed(3)}`
              : '--'
      }
    }
  }

  _say(title: string, text: string, kind = 'info'): void {
    const last = this.messages[this.messages.length - 1]
    if (last && last.title === title && last.text === text) return
    this.messages.push({ title, text, kind, ttl: 6.5, t: this.time })
    if (this.messages.length > 6) this.messages.shift()
    this.frontEnd?.onMessage?.(this.messages[this.messages.length - 1])
  }

  _pruneMessages(dt: number): void {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      this.messages[i].ttl -= dt
      if (this.messages[i].ttl <= 0) this.messages.splice(i, 1)
    }
  }

  /** The three sector cells. Only splits banked on the CURRENT lap are reported: the HUD treats any non-empty sector status as "a sector was just set" and raises an event card for it. */
  _composeSectors(st: RaceCarState): void {
    const shown = st.shownSectors,
      status = st.shownStatus
    const held = st.heldSectors ?? (st.heldSectors = [0, 0, 0])
    for (let i = 0; i < 3; i++) {
      const done = st.currentSectors[i] > 0
      shown[i] = done ? st.currentSectors[i] : 0
      status[i] = done ? st.sectorStatus[i] : ''
      // The PREVIOUS lap's split, published alongside so the timing block can
      // hold it greyed instead of printing '--.---'.
      held[i] = st.lastSectors?.[i] > 0 ? st.lastSectors[i] : 0
    }
  }

  snapshot(
    index = this.playerIndex,
    rows: RaceSnapshot['standings'] = [],
  ): RaceSnapshot {
    const st = this.state[index] ?? this.state[0]
    const car = this.cars[st.index]
    this._composeSectors(st)
    const running =
      st.timingArmed || (this.sessionType === 'race' && this.raceStart > 0)
    const now = running ? Math.max(0, this.time - st.lapStart) : 0

    const sector = this.circuit.sectorOf(car.vehicle.trackS)
    let delta = 0,
      deltaLive = false
    if (isFinite(st.bestLap) && st.timingArmed) {
      const refSplit = st.bestSectorTimes
        .slice(0, sector)
        .reduce((a, b) => a + (isFinite(b) ? b : 0), 0)
      const done = st.currentSectors.slice(0, sector).reduce((a, b) => a + b, 0)
      const inSector = this.time - st.sectorStart
      const refSector = isFinite(st.bestSectorTimes[sector])
        ? st.bestSectorTimes[sector]
        : 0
      const frac = refSector > 0 ? clamp(inSector / refSector, 0, 1.6) : 0
      delta = done + inSector - (refSplit + refSector * frac)
      deltaLive = true
    }

    const msg = this.messages[this.messages.length - 1]

    // The HUD reuses its rows. Other callers receive an independent snapshot.
    rows.length = this.standings.length
    for (const [i, s] of this.standings.entries()) {
      const row = rows[i] ?? (rows[i] = {} as RaceSnapshot['standings'][number])
      row.index = s.index
      row.code = s.code
      row.name = s.name
      row.number = s.number
      row.colour = s.colour
      row.position = s.position
      row.gap = isFinite(s.gap) ? s.gap : null
      row.interval = isFinite(s.interval) ? s.interval : null
      row.gapText =
        s.position === 1
          ? this.sessionType === 'race'
            ? 'leader'
            : s.gapText
          : s.gapText
      row.compound = s.compound
      row.tyreAge = s.tyreAge
      row.pit = !!s.pit
      row.drs = !!s.drsOpen
      row.blue = !!s.blue
      row.retired = s.retired
      row.out = s.out
      row.penalty = Math.max(0, s.penalty - s.penaltyServed)
    }
    return {
      phase: this.phase,
      sessionType: this.sessionType,
      sessionLabel: this.def.labelKey,
      sessionShort: this.def.short,
      sessionTimeText: this.def.timed ? formatClock(this.sessionRemaining) : '',
      sessionRemaining: this.sessionRemaining,
      lap: clamp(st.lapsDone + 1, 1, this.totalLaps),
      lapsDone: st.lapsDone,
      totalLaps: this.totalLaps,
      currentLapText: formatLapTime(now),
      lastLapText: formatLapTime(st.lastLap),
      bestLapText: formatLapTime(st.bestLap),
      sectorStatus: st.shownStatus,
      // ONE LAP RECORD. Everything below belongs to the LAP IN PROGRESS:
      // `sectorTimes[i]` for the splits banked, `sectorLive` for the one being
      // driven, zero for the ones to come.
      sectorTimes: st.shownSectors,
      sectorIndex: sector,
      // NOT `sectorStart > 0`: a staged capture rebases the timing trace off
      // `this.time`, near zero when a shot is armed, so lap and sector starts
      // are legitimately NEGATIVE.
      sectorLive:
        running &&
        st.timingArmed &&
        this.time - st.sectorStart > 0 &&
        this.time - st.sectorStart < 400
          ? this.time - st.sectorStart
          : 0,
      // Kept for anything that still wants the carry-forward (the front end);
      // the HUD no longer draws it.
      prevSectorTimes: st.heldSectors,
      // Laps still to be completed INCLUDING the one in progress — one
      // definition, published once, so nothing can disagree with
      // `lap/totalLaps`.
      lapsRemaining: Math.max(
        0,
        this.totalLaps - clamp(st.lapsDone + 1, 1, this.totalLaps) + 1,
      ),
      weatherLabel:
        this.weather?.conditions?.labelKey ?? this.weather?.labelKey ?? null,
      delta,
      deltaText: deltaLive ? formatDelta(delta) : '',
      flag: this.flag,
      sectorFlags: this.sectorFlags,
      drsEnabled: this.drsEnabled,
      bestOverall: this.bestLapOverall,
      fastestLap: this.fastestLap,
      playerCode: st.code,
      countdown: this.countdown,
      lights: this.lights,
      banner: this.banner ?? (msg ? msg.title : null),
      message: msg ?? null,
      penalty: Math.max(0, st.penalty - st.penaltyServed),
      warnings: st.warnings,
      pitting: !!st.pitState || !!st.pit,
      pitPhase: st.pitState?.phase ?? (st.pit ? 'in' : null),
      pitLimiter: !!st.pitState,
      safetyCar: this.safetyCar.active,
      vsc: this.vsc.active,
      classification: this.classification,
      standings: rows,
    }
  }

  carDots(out: CarDot[] = []): CarDot[] {
    let n = 0
    for (const st of this.state) {
      if (st.out || st.retired) continue
      const v = this.cars[st.index].vehicle
      const dot =
        out[n] ??
        (out[n] = { index: 0, s: 0, lateral: 0, position: 0, colour: '' })
      dot.index = st.index
      dot.s = v.trackS
      dot.lateral = v.trackLateral
      dot.position = st.position
      dot.colour = st.colour
      n++
    }
    out.length = n
    return out
  }

  dispose(): void {
    this.frontEnd?.dispose()
    this.frontEnd = null
  }
}

/** The attract shot's orbit angle, framed by eye. See `_enterAttract`. */
