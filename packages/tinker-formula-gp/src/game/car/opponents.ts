/** AI drivers, racecraft and the opponent field: `buildRacingLine` and `buildSpeedProfile` precompute a driveable line and quasi-steady speed profile, then `AIDriver` drives the same `Vehicle` as the player with nothing scripted. Steering is pure pursuit, braking scans the profile predictively, and overtakes, defence, mistakes and starts all come from real lateral objectives and per-driver personas. */

import * as THREE from 'three'
import { clamp, lerp, smoothLoop } from 'tinker-share/lib/math'
import type {
  CarModel,
  DetailLevel,
} from 'tinker-share/models/vehicles/formula1'
import { withLivery, type GridEntry } from './teams'
import { makeRng, hashSeed, type Rng } from 'tinker-share/lib/textures/noise'
import {
  Vehicle,
  type VehicleCircuit,
  type VehicleCircuitSample,
  type VehicleGroundProbe,
  type TrackOffset,
} from './vehicle'
import { wrapDelta } from '../rules'

import { HULL, circleHit, type BarrierContacts } from 'tinker-share/scenes/track/world/contact'

const CAR_HALF_WIDTH = 1.0
const PASS_PREDICTION_TIMES = [0, 0.5, 1] as const
const EDGE_MARGIN = 0.1 // F1 cars genuinely put a wheel on the paint

interface AICircuitSample extends VehicleCircuitSample {
  readonly position: THREE.Vector3
  readonly right: THREE.Vector3
}

/** Minimal structural view of `track/circuit.ts`; extends `VehicleCircuit` so the same object can be passed to `new Vehicle({ circuit })` without a cast. */
interface AICircuit extends VehicleCircuit {
  readonly step: number
  readonly samples: readonly AICircuitSample[]
  curvatureAt(s: number): number
  drsZoneAt(s: number): object | null
  gridSlot(i: number): TrackOffset
}

type RacingLine = Float32Array & {
  limit?: number
}

type SpeedProfile = Float32Array & {
  line?: RacingLine
}

interface Persona {
  skill: number
  aggression: number
  consistency: number
  racecraft: number
  defence: number
  reaction: number
  brakeConfidence: number
  paceScale: number
  launchThrottle?: number
}

interface Mistake {
  type: 'lockup' | 'wide' | 'snap'
  /** How long the mistake lasts, seconds. */
  duration: number
  /** Time left on the mistake, seconds. */
  t: number
  /** 1 at the start of the mistake, fading to 0. */
  strength: number
  /** Which way the car goes wrong, -1 left / +1 right. */
  side: number
}

interface RaceContext {
  ahead: Vehicle | null
  aheadGap: number
  aheadLat: number
  aheadSpeed: number
  behind: Vehicle | null
  behindGap: number
  behindLat: number
  behindSpeed: number
  aheadSpeedLimit: number
  minLateral: number
  maxLateral: number
  tow: number
  pressure: number
}

export interface OpponentCar {
  entry: GridEntry
  vehicle: Vehicle
  model: CarModel
  previousPosition: THREE.Vector3
  previousRotation: THREE.Quaternion
  previousWheelSpin: number[]
  previousYaw: number
  previousSpeed: number
  ai: AIDriver | null
  index: number
  distance: number
  lastS: number
}

type Rival = Vehicle | OpponentCar

const _lineCache = new WeakMap<AICircuit, RacingLine>()

function racingLineFor(circuit: AICircuit): RacingLine {
  let line = _lineCache.get(circuit)
  if (!line) {
    line = buildRacingLine(circuit)
    _lineCache.set(circuit, line)
  }
  return line
}

function buildRacingLine(circuit: AICircuit): RacingLine {
  const n = circuit.samples.length
  const step = circuit.step
  const limit = Math.max(0.6, circuit.halfWidth - CAR_HALF_WIDTH + EDGE_MARGIN)
  const iterations = 900
  const relax = 0.45
  const blend = 0.32
  const lateShift = 13 // metres of apex delay on a corner onto a straight

  // Flatten the geometry we need into plain arrays — this loop runs ~1.3M times.
  const cx = new Float64Array(n),
    cz = new Float64Array(n)
  const rx = new Float64Array(n),
    rz = new Float64Array(n)
  const kap = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const sm = circuit.samples[i]
    cx[i] = sm.position.x
    cz[i] = sm.position.z
    rx[i] = sm.right.x
    rz[i] = sm.right.z
    kap[i] = sm.curvature
  }

  const off = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    off[i] = clamp(
      Math.sign(kap[i]) * limit * clamp(Math.abs(kap[i]) * 150, 0, 1),
      -limit,
      limit,
    )
  }

  for (let pass = 0; pass < iterations; pass++) {
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n,
        q = (i + 1) % n
      const ax = cx[p] + rx[p] * off[p],
        az = cz[p] + rz[p] * off[p]
      const bx = cx[i] + rx[i] * off[i],
        bz = cz[i] + rz[i] * off[i]
      const dx = cx[q] + rx[q] * off[q],
        dz = cz[q] + rz[q] * off[q]
      const d = ((ax + dx) * 0.5 - bx) * rx[i] + ((az + dz) * 0.5 - bz) * rz[i]
      off[i] = clamp(off[i] + relax * d, -limit, limit)
    }
  }

  const blurred = smoothLoop(off, Math.max(2, Math.round(9 / step)), 3)
  for (let i = 0; i < n; i++)
    off[i] = clamp(lerp(off[i], blurred[i], blend), -limit, limit)

  // --- late apex ---
  const straightThresh = 1 / 320
  const runAhead = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let d = 0
    for (let k = 1; k < n && d < 420; k++) {
      if (Math.abs(kap[(i + k) % n]) > straightThresh) break
      d += step
    }
    runAhead[i] = d
  }
  const cornerMask = new Float64Array(n)
  for (let i = 0; i < n; i++)
    cornerMask[i] = clamp(Math.abs(kap[i]) * 220, 0, 1)
  const shiftRaw = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let best = 0
    for (let k = 0; k < 40; k++) best = Math.max(best, runAhead[(i + k) % n])
    shiftRaw[i] = clamp(best / 340, 0, 1) * cornerMask[i]
  }
  const shift = smoothLoop(shiftRaw, Math.max(3, Math.round(26 / step)), 3)

  const out = new Float32Array(n) as RacingLine
  for (let i = 0; i < n; i++) {
    const src = i - shift[i] * (lateShift / step)
    const f = ((src % n) + n) % n
    const a = Math.floor(f) % n,
      t = f - Math.floor(f)
    out[i] = clamp(lerp(off[a], off[(a + 1) % n], t), -limit, limit)
  }
  out.limit = limit
  return out
}

const _profileCache = new WeakMap<AICircuit, SpeedProfile>()

function speedProfileFor(
  circuit: AICircuit,
  vehicle: Vehicle,
  opts?: SpeedProfileOptions,
): SpeedProfile {
  let p = _profileCache.get(circuit)
  if (!p) {
    p = buildSpeedProfile(circuit, vehicle, opts)
    _profileCache.set(circuit, p)
  }
  return p
}

interface SpeedProfileOptions {
  line?: RacingLine
}

function buildSpeedProfile(
  circuit: AICircuit,
  vehicle: Vehicle,
  o: SpeedProfileOptions = {},
): SpeedProfile {
  const line = o.line ?? racingLineFor(circuit)
  const cfg = vehicle.cfg
  const n = circuit.samples.length
  const grip = 0.965 // fraction of peak the profile plans for
  const rearTraction = 0.66
  const power =
    cfg.maxTorque *
    ((2 * Math.PI * cfg.redline * 0.8) / 60) *
    cfg.driveEfficiency

  // --- geometry of the LINE (not the centreline) ---
  const px = new Float64Array(n),
    py = new Float64Array(n),
    pz = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const sm = circuit.samples[i]
    px[i] = sm.position.x + sm.right.x * line[i]
    py[i] = sm.position.y
    pz[i] = sm.position.z + sm.right.z * line[i]
  }
  const ds = new Float64Array(n) // arc length of segment i -> i+1
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    ds[i] =
      Math.hypot(px[j] - px[i], pz[j] - pz[i], py[j] - py[i]) || circuit.step
  }
  const kappa = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n,
      c = (i + 1) % n
    const ab = Math.hypot(px[i] - px[a], pz[i] - pz[a])
    const bc = Math.hypot(px[c] - px[i], pz[c] - pz[i])
    const ca = Math.hypot(px[a] - px[c], pz[a] - pz[c])
    const area =
      Math.abs(
        (px[i] - px[a]) * (pz[c] - pz[a]) - (px[c] - px[a]) * (pz[i] - pz[a]),
      ) * 0.5
    kappa[i] =
      area < 1e-7 || ab * bc * ca < 1e-7 ? 0 : (4 * area) / (ab * bc * ca)
  }
  const kSmooth = smoothLoop(kappa, 3, 2)

  const dragAccel = (v: number, cd: number): number => dragDecel(cfg, cd, v)
  const totalGrip = (v: number): number => vehicle.corneringLimit(v) * grip

  const cd = cfg.cdA * (1 - cfg.drsDragDrop)
  const vCap = Math.cbrt((2 * (power + cfg.ersPowerW)) / (cfg.rho * cd))

  const speeds = new Float32Array(n) as SpeedProfile

  // --- 1. quasi-steady cornering limit ---
  for (let i = 0; i < n; i++) {
    const k = Math.max(kSmooth[i], 1e-6)
    let v = 45
    for (let it = 0; it < 20; it++)
      v = Math.min(vCap, Math.sqrt(totalGrip(v) / k))
    speeds[i] = v
  }

  // --- 2. backward pass: braking ---
  for (let pass = 0; pass < 3; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = (i + 1) % n
      const vNext = speeds[j]
      const vMid = (speeds[i] + vNext) * 0.5
      const g = totalGrip(vMid)
      const lat = kSmooth[i] * vMid * vMid
      const longAvail = Math.sqrt(Math.max(0, g * g - lat * lat))
      const a = longAvail + dragAccel(vMid, cfg.cdA)
      speeds[i] = Math.min(speeds[i], Math.sqrt(vNext * vNext + 2 * a * ds[i]))
    }
  }

  // --- 3. forward pass: traction and power ---
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n
      const vPrev = speeds[p]
      const vMid = (vPrev + speeds[i]) * 0.5
      const g = totalGrip(vMid)
      const lat = kSmooth[p] * vMid * vMid
      const longAvail = Math.sqrt(Math.max(0, g * g - lat * lat)) * rearTraction
      const aPower =
        (power + cfg.ersPowerW * 0.5) / (cfg.mass * Math.max(vMid, 9))
      const a = Math.min(longAvail, aPower) - dragAccel(vMid, cfg.cdA)
      if (a <= 0) continue
      speeds[i] = Math.min(speeds[i], Math.sqrt(vPrev * vPrev + 2 * a * ds[p]))
    }
  }

  speeds.line = line
  return speeds
}

function makePersona(rng: Rng, driverRank: number, count: number): Persona {
  const rank = count > 1 ? driverRank / (count - 1) : 0
  const tierPace = rank < 0.3 ? 0.998 : rank < 0.7 ? 0.973 : 0.948
  const j = () => rng() - 0.5
  const skill = clamp(0.985 - rank * 0.055 + j() * 0.03, 0.895, 0.998)
  return {
    skill,
    aggression: clamp(0.32 + rng() * 0.62 + (0.5 - rank) * 0.12, 0.08, 0.99),
    consistency: clamp(0.42 + skill * 0.55 + j() * 0.24, 0.15, 0.99),
    racecraft: clamp(0.3 + skill * 0.6 + j() * 0.3, 0.1, 0.99),
    defence: clamp(0.25 + rng() * 0.7, 0.05, 0.98),
    reaction: 0.16 + (1 - skill) * 1.6 + rng() * 0.16,
    brakeConfidence: clamp(0.795 + skill * 0.155 + j() * 0.035, 0.74, 0.965),
    paceScale: clamp(tierPace - rank * 0.008 + j() * 0.01, 0.93, 1.0),
  }
}

const _v = new THREE.Vector3()
const _t = new THREE.Vector3()

/** Linearly interpolate a looped profile sampled every `step` metres. */
export function sampleProfile(
  arr: ArrayLike<number>,
  s: number,
  step: number,
): number {
  const n = arr.length
  const f = s / step
  const i = Math.floor(f) % n
  return lerp(arr[i], arr[(i + 1) % n], f - Math.floor(f))
}

function dragDecel(
  cfg: { rho: number; mass: number },
  cd: number,
  v: number,
): number {
  return (0.5 * cfg.rho * cd * v * v) / cfg.mass
}

/** Pure-pursuit steering angle to `target` in the car's frame; `minDistance` keeps the geometry stable when the target is almost on top of the car. */
function pursuitAngle(
  veh: Vehicle,
  target: THREE.Vector3,
  minDistance: number,
): number {
  _t.subVectors(target, veh.position)
  const cy = Math.cos(veh.yaw),
    sy = Math.sin(veh.yaw)
  const localX = _t.x * cy - _t.z * sy // dot with right = (cos, 0, -sin)
  const localZ = Math.max(1, -_t.x * sy - _t.z * cy)
  const alpha = Math.atan2(localX, localZ)
  const Ld = Math.max(minDistance, Math.hypot(localX, localZ))
  return Math.atan2(2 * veh.cfg.wheelbase * Math.sin(alpha), Ld)
}

const BRAKE_SCAN = (() => {
  const a = []
  for (let d = 0; d <= 60; d += 4) a.push(d)
  for (let d = 70; d <= 300; d += 10) a.push(d)
  return a
})()

type AIDriverMode = 'race' | 'launch' | 'recover'

interface AIDriverOptions {
  vehicle: Vehicle
  circuit: AICircuit
  profile?: SpeedProfile
  line?: RacingLine
  skill?: number
  seed?: number
  name?: string
  gridIndex?: number
  driverRank?: number
  fieldSize?: number
}

export class AIDriver {
  vehicle: Vehicle
  circuit: AICircuit
  profile: SpeedProfile
  line: RacingLine
  gridIndex: number

  /** The driver's own random stream — never `Math.random`. */
  rng: Rng
  persona: Persona

  lineLimit: number

  // --- live state ---
  time: number
  mode: AIDriverMode
  lateralBias: number
  targetLateral: number
  tactical: number
  _steer: number
  _throttle: number
  _brake: number
  errorPhase: number

  attackSide: number
  attackTimer: number
  defendSide: number
  defendTimer: number
  towStrength: number
  blueFlag: boolean

  mistake: Mistake | null
  /** Seconds until the next mistake is considered. */
  mistakeCooldown: number

  launched: boolean
  launchTimer: number
  launchJump: number
  stalledTime = 0
  raceTime: number

  distance?: number

  constructor({
    vehicle,
    circuit,
    profile,
    line,
    skill,
    seed = 1,
    name = 'AI',
    gridIndex = 0,
    driverRank = gridIndex,
    fieldSize = 20,
  }: AIDriverOptions) {
    this.vehicle = vehicle
    this.circuit = circuit
    this.profile = profile ?? speedProfileFor(circuit, vehicle)
    this.line = line ?? this.profile.line ?? racingLineFor(circuit)
    this.gridIndex = gridIndex

    this.rng = makeRng(hashSeed(`ai:${name}:${seed}`))
    this.persona = makePersona(this.rng, driverRank, fieldSize)
    if (skill !== undefined) {
      this.persona.skill = skill
      this.persona.brakeConfidence = clamp(0.8 + skill * 0.155, 0.74, 0.965)
      this.persona.paceScale = clamp(0.955 + skill * 0.045, 0.94, 1.0)
      this.persona.consistency = clamp(0.5 + skill * 0.5, 0.2, 0.99)
    }
    this.lineLimit = this.line.limit ?? circuit.halfWidth - CAR_HALF_WIDTH

    this.time = 0
    this.mode = 'race'
    this.lateralBias = vehicle.trackLateral
    this.targetLateral = this.lateralBias
    this.tactical = 0 // smoothed tactical offset from the line
    this._steer = 0
    this._throttle = 0
    this._brake = 0
    this.errorPhase = this.rng() * Math.PI * 2

    this.attackSide = 0
    this.attackTimer = 0
    this.defendSide = 0
    this.defendTimer = 0
    this.towStrength = 0
    this.blueFlag = false

    this.mistake = null
    this.mistakeCooldown = 3 + this.rng() * 6

    this.launched = vehicle.speed > 3
    this.launchTimer = 0
    this.launchJump = this.rng() < 0.12 ? -0.06 : 0 // the odd driver anticipates
    this.raceTime = 0
  }

  // --- sampling helpers ---
  rawSpeedAt(s: number): number {
    return sampleProfile(this.profile, this.circuit.wrapS(s), this.circuit.step)
  }

  lineAt(s: number): number {
    return sampleProfile(this.line, this.circuit.wrapS(s), this.circuit.step)
  }

  get paceScale(): number {
    return this.persona.paceScale * (this.blueFlag ? 0.93 : 1)
  }

  brakeCapacity(v: number): number {
    const cfg = this.vehicle.cfg
    return this.vehicle.corneringLimit(v) * 0.97 + dragDecel(cfg, cfg.cdA, v)
  }

  targetSpeedAt(s: number): number {
    return this.rawSpeedAt(s) * this.paceScale
  }

  // --- main update ---
  update(dt: number, rivals?: readonly Rival[] | null): void {
    const veh = this.vehicle
    const circuit = this.circuit
    this.time += dt

    const s = veh.trackS
    const speed = veh.speed
    const hw = circuit.halfWidth

    const ctx = this._scanRivals(rivals, s, speed)

    // --- standing start ---
    if (!this.launched) {
      if (speed > 7) {
        this.launched = true
        this.raceTime = 0
        this._steer = veh.controls.steer
      } else {
        this._launch(dt, ctx)
        return
      }
    }
    this.raceTime += dt

    // --- aerodynamic interaction ---
    this.towStrength = lerp(this.towStrength, ctx.tow, 1 - Math.exp(-dt * 4))

    this._updateMistakes(dt, ctx)

    // --- off-track recovery ---
    const absLat = Math.abs(veh.trackLateral)
    if (this.mode !== 'recover' && absLat > hw + 1.9) this.mode = 'recover'
    if (
      this.mode === 'recover' &&
      absLat < hw - 0.6 &&
      Math.abs(veh.slipAngle[2]) < 0.14
    )
      this.mode = 'race'

    // --- lateral objective ---
    // Keep the launch sightline while progressively joining the racing line.
    const join =
      this.launchTimer > 0 ? THREE.MathUtils.smoothstep(this.raceTime, 0, 2) : 1
    const lookahead = lerp(16, clamp(6.5 + speed * 0.4, 8.5, 36), join)
    let tactical = 0
    let limit = this.lineLimit

    if (this.mode === 'recover') {
      // Rejoin at a shallow angle, never straight back across the racing line.
      tactical =
        Math.sign(veh.trackLateral || 1) * (hw - 2.2) -
        this.lineAt(s + lookahead)
      limit = hw + 6
    } else {
      const defence = this._defendOffset(dt, ctx, s)
      tactical = this._overtakeOffset(dt, ctx, s, lookahead, rivals)
      if (!this.attackSide) tactical += defence
      if (this.blueFlag) tactical += -Math.sign(this.lineAt(s + 40) || 1) * 2.6
      if (this.mistake?.type === 'wide')
        tactical += this.mistake.side * 3.0 * this.mistake.strength
    }

    this.tactical = lerp(this.tactical, tactical, 1 - Math.exp(-dt * 5.5))
    const base = lerp(
      veh.trackLateral,
      this.lineAt(s + lookahead),
      0.35 + 0.65 * join,
    )
    this.targetLateral = this._clearLane(base + this.tactical, ctx, limit)
    this.lateralBias = lerp(
      this.lateralBias,
      this.targetLateral,
      1 - Math.exp(-dt * 8),
    )

    // --- pure pursuit steering ---
    circuit.pointAt(s + lookahead, this.lateralBias, 0, _v)
    let delta = pursuitAngle(veh, _v, 5)

    // Yaw-rate damping: catch the slide instead of chasing the target through it.
    const rDesired = -(veh.u * Math.tan(delta)) / veh.cfg.wheelbase
    delta += clamp((veh.yawRate - rDesired) * 0.055, -0.06, 0.06)

    const noise =
      Math.sin(this.time * 1.9 + this.errorPhase) *
      (1 - this.persona.consistency) *
      0.09
    const snap =
      this.mistake?.type === 'snap'
        ? Math.sin(this.time * 17) * 0.22 * this.mistake.strength
        : 0
    const raw = clamp(
      delta / Math.max(0.05, veh.steerLock(speed)) + noise + snap,
      -1,
      1,
    )
    // Ease the steering response in after launch so the handover is smooth.
    const steerRate = lerp(
      4,
      16,
      THREE.MathUtils.smoothstep(this.raceTime, 0, 2.5),
    )
    this._steer = lerp(this._steer, raw, 1 - Math.exp(-dt * steerRate))

    // --- longitudinal control ---
    const { throttle, brake } = this._pedals(dt, s, speed, ctx)

    veh.drsActive = veh.drsAvailable && speed > 42 && this._brake < 0.05

    veh.setControls({
      steer: this._steer,
      throttle,
      brake,
    })
  }

  // --- longitudinal ---
  _pedals(
    dt: number,
    s: number,
    speed: number,
    ctx: RaceContext,
  ): { throttle: number; brake: number } {
    const veh = this.vehicle
    const p = this.persona

    const conf =
      p.brakeConfidence *
      (1 + this.attackTimer * 0.1 * p.aggression) *
      (1 + Math.sin(s * 0.011 + this.errorPhase) * (1 - p.consistency) * 0.035)
    let vLimit = Infinity
    for (let i = 0; i < BRAKE_SCAN.length; i++) {
      const d = BRAKE_SCAN[i]
      // Allow 6% over the planned speed at d=0 so a straight is not read as a mistake.
      const vProfile =
        this.targetSpeedAt(s + d + speed * 0.05) * (d === 0 ? 1.06 : 1)
      if (vProfile >= speed && d > 0) continue
      const aB = this.brakeCapacity((speed + vProfile) * 0.5) * conf
      const v = Math.sqrt(vProfile * vProfile + 2 * aB * d)
      if (v < vLimit) vLimit = v
    }
    if (!isFinite(vLimit)) vLimit = this.targetSpeedAt(s + 10)

    // Traffic: never plan to arrive faster than the car in front is going.
    vLimit = Math.min(vLimit, ctx.aheadSpeedLimit)
    if (this.mode === 'recover') vLimit = Math.min(vLimit, 32)
    if (this.blueFlag) vLimit *= 0.94

    const err = vLimit - speed
    let throttle = 0,
      brake = 0
    if (err > 0.15) {
      throttle = clamp(err * 0.42 + 0.1, 0, 1)
    } else {
      brake = clamp(-err * 0.2, 0, 1)
      brake *= clamp(1.15 - Math.abs(veh.gLat) * 0.3, 0.25, 1)
    }
    if (this.mistake?.type === 'lockup') {
      brake = clamp(brake + 0.55 * this.mistake.strength, 0, 1)
      throttle = 0
    }

    const capacity = Math.max(6, veh.corneringLimit(speed))
    const latUse = clamp((Math.abs(veh.gLat) * 9.81) / capacity, 0, 1)
    const tractionCap = clamp(
      Math.sqrt(Math.max(0.03, 1 - latUse * latUse)) * (1.06 + p.skill * 0.22),
      0.14,
      1,
    )
    throttle = Math.min(throttle, tractionCap)

    const rearSlip = (veh.slipRatio[2] + veh.slipRatio[3]) * 0.5
    if (rearSlip > 0.16) throttle *= clamp(1 - (rearSlip - 0.16) * 2.2, 0.25, 1)

    if (this.launchTimer > 0 && this.raceTime < 2) {
      const launchBlend = THREE.MathUtils.smoothstep(this.raceTime, 0, 2)
      throttle = Math.min(throttle, lerp(p.launchThrottle ?? 1, 1, launchBlend))
    }

    if (brake > 0.04) throttle = 0
    if (!veh.onTrack && this.mode !== 'recover') throttle *= 0.6

    this._throttle = lerp(this._throttle, throttle, 1 - Math.exp(-dt * 22))
    this._brake = lerp(this._brake, brake, 1 - Math.exp(-dt * 26))
    return { throttle: this._throttle, brake: this._brake }
  }

  // --- racecraft ---
  /** One pass over the field: nearest cars ahead and behind, tow, and the lateral avoidance to apply right now. */
  _scanRivals(
    rivals: readonly Rival[] | null | undefined,
    s: number,
    speed: number,
  ): RaceContext {
    const circuit = this.circuit
    const veh = this.vehicle
    const myLat = veh.trackLateral
    const ctx: RaceContext = {
      ahead: null,
      aheadGap: Infinity,
      aheadLat: 0,
      aheadSpeed: 0,
      behind: null,
      behindGap: Infinity,
      behindLat: 0,
      behindSpeed: 0,
      aheadSpeedLimit: Infinity,
      minLateral: -Infinity,
      maxLateral: Infinity,
      tow: 0,
      pressure: 0,
    }
    this.blueFlag = false
    if (!rivals) return ctx

    const L = circuit.length

    for (let i = 0; i < rivals.length; i++) {
      const car = rivals[i]
      const r = 'vehicle' in car ? car.vehicle : car
      if (r === veh) continue
      const ds = wrapDelta(s, r.trackS, L)
      if (Math.abs(ds) > 90) continue
      const dLat = r.trackLateral - myLat

      if (ds > 0) {
        if (ds < ctx.aheadGap) {
          ctx.aheadGap = ds
          ctx.ahead = r
          ctx.aheadLat = r.trackLateral
          ctx.aheadSpeed = r.speed
        }
        // Tow only counts when we are genuinely in the wake.
        if (Math.abs(dLat) < 2.8) {
          ctx.tow = Math.max(ctx.tow, clamp((55 - ds) / 48, 0, 1))
        }
      } else if (ds < 0) {
        const gap = -ds
        if (gap < ctx.behindGap) {
          ctx.behindGap = gap
          ctx.behind = r
          ctx.behindLat = r.trackLateral
          ctx.behindSpeed = r.speed
        }
        const carDistance = 'distance' in car ? car.distance : undefined
        if (
          carDistance !== undefined &&
          this.distance !== undefined &&
          carDistance - this.distance > L * 0.75 &&
          gap < 60
        ) {
          this.blueFlag = true
        }
      }

      // Check every car in our lane, even if a closer rival is alongside.
      const lateral = Math.abs(dLat)
      if (ds > 0 && lateral < 2 * CAR_HALF_WIDTH) {
        const closing = Math.max(0, speed - r.speed)
        const room = ds - 6.4 - closing * 0.45
        const limit =
          room > 0
            ? Math.sqrt(r.speed * r.speed + 2 * 10 * room)
            : Math.max(0, r.speed + room * 2)
        // Ease off the brake as the noses come alongside one another.
        const overlap = clamp((2 * CAR_HALF_WIDTH - lateral) / 0.45, 0, 1)
        const safeSpeed = lerp(Math.max(speed, limit), limit, overlap)
        ctx.aheadSpeedLimit = Math.min(ctx.aheadSpeedLimit, safeSpeed)
      }

      // Reserve the occupied side through the whole pass so the racing line or a defence cannot pull us through another car.
      if (Math.abs(ds) < 7 && lateral > 0.6) {
        const clearance = Math.min(2.55, lateral + 0.65)
        if (dLat > 0)
          ctx.maxLateral = Math.min(ctx.maxLateral, r.trackLateral - clearance)
        else
          ctx.minLateral = Math.max(ctx.minLateral, r.trackLateral + clearance)
      }
    }

    ctx.pressure = ctx.behind ? clamp(1 - ctx.behindGap / 30, 0, 1) : 0
    return ctx
  }

  _clearLane(target: number, ctx: RaceContext, limit: number): number {
    const lo = Math.max(-limit, ctx.minLateral)
    const hi = Math.min(limit, ctx.maxLateral)
    if (lo <= hi) return clamp(target, lo, hi)
    // Boxed in: hold a predictable line until a gap opens.
    return clamp(this.vehicle.trackLateral, -limit, limit)
  }

  _overtakeOffset(
    dt: number,
    ctx: RaceContext,
    s: number,
    lookahead: number,
    rivals?: readonly Rival[] | null,
  ): number {
    const p = this.persona
    const speed = this.vehicle.speed
    const closing = speed - ctx.aheadSpeed
    const canAttack =
      ctx.ahead &&
      ctx.aheadGap <= 34 &&
      !this.blueFlag &&
      (closing > 0.5 || this.towStrength > 0.35 || this.attackSide !== 0)
    const line = this.lineAt(s + lookahead)
    const width = 2.7 + p.aggression * 0.5

    if (canAttack) {
      const curvature = this.circuit.curvatureAt(
        s + clamp(speed * 1.6, 40, 140),
      )
      const inside = Math.abs(curvature) > 0.0025 ? Math.sign(curvature) : 0
      const left = ctx.aheadLat - width
      const right = ctx.aheadLat + width
      if (!this.attackSide) {
        const leftClear = this._passLaneClear(left, s, speed, rivals)
        const rightClear = this._passLaneClear(right, s, speed, rivals)
        if (leftClear && rightClear) {
          const insideBonus = 1.5 * p.aggression
          const leftCost =
            Math.abs(left - line) - (inside === -1 ? insideBonus : 0)
          const rightCost =
            Math.abs(right - line) - (inside === 1 ? insideBonus : 0)
          this.attackSide = leftCost <= rightCost ? -1 : 1
        } else if (leftClear || rightClear) {
          this.attackSide = leftClear ? -1 : 1
        }
      }

      const target = ctx.aheadLat + this.attackSide * width
      if (this.attackSide && this._passLaneClear(target, s, speed, rivals)) {
        this.attackTimer = Math.min(
          1,
          this.attackTimer + dt * (1.2 + p.racecraft * 0.8),
        )
        return (target - line) * this.attackTimer
      }
    }

    this.attackTimer = Math.max(0, this.attackTimer - dt * 1.5)
    if (this.attackTimer === 0) this.attackSide = 0
    return 0
  }

  _passLaneClear(
    target: number,
    s: number,
    speed: number,
    rivals?: readonly Rival[] | null,
  ): boolean {
    if (Math.abs(target) > this.lineLimit) return false
    const myLat = this.vehicle.trackLateral
    for (const car of rivals ?? []) {
      const rival = 'vehicle' in car ? car.vehicle : car
      if (rival === this.vehicle) continue
      const gap = wrapDelta(s, rival.trackS, this.circuit.length)
      const relativeSpeed = rival.speed - speed
      // Check the move into the lane as well as the space at its destination.
      for (const t of PASS_PREDICTION_TIMES) {
        const predictedGap = gap + relativeSpeed * t
        if (Math.abs(predictedGap) >= 6.4) continue
        const lateral = lerp(myLat, target, Math.min(1, t * 2))
        if (Math.abs(rival.trackLateral - lateral) < 2 * CAR_HALF_WIDTH + 0.35)
          return false
      }
    }
    return true
  }

  _defendOffset(dt: number, ctx: RaceContext, s: number): number {
    const p = this.persona
    if (!ctx.behind || ctx.behindGap > 22 || this.blueFlag) {
      this.defendTimer = Math.max(0, this.defendTimer - dt * 1.2)
      if (this.defendTimer <= 0) this.defendSide = 0
      return this.defendSide * this.defendTimer * 2.0
    }
    const threat = ctx.behindSpeed > this.vehicle.speed - 1.5
    if (!threat) {
      this.defendTimer = Math.max(0, this.defendTimer - dt)
      return this.defendSide * this.defendTimer * 2.0
    }

    this.defendTimer = Math.min(1, this.defendTimer + dt * 1.4)
    if (this.defendSide === 0) {
      const kAhead = this.circuit.curvatureAt(
        s + clamp(this.vehicle.speed * 1.5, 40, 130),
      )
      this.defendSide =
        Math.abs(kAhead) > 0.0025
          ? Math.sign(kAhead)
          : Math.sign(ctx.behindLat - this.vehicle.trackLateral) || 1
    }
    return this.defendSide * (0.9 + p.defence * 1.9) * this.defendTimer
  }

  // --- fallibility ---
  _updateMistakes(dt: number, ctx: RaceContext): void {
    if (this.mistake) {
      this.mistake.t -= dt
      this.mistake.strength = clamp(
        this.mistake.t / this.mistake.duration,
        0,
        1,
      )
      if (this.mistake.t <= 0) {
        this.mistake = null
        this.mistakeCooldown = 5 + this.rng() * 12
      }
      return
    }
    this.mistakeCooldown -= dt
    if (this.mistakeCooldown > 0) return

    const p = this.persona
    const rate =
      (1 - p.consistency) * 0.11 + ctx.pressure * 0.07 + this.attackTimer * 0.05
    if (this.rng() > rate * dt * 60 * 0.016) return

    const braking = this._brake > 0.35
    const roll = this.rng()
    const type = braking
      ? roll < 0.7
        ? 'lockup'
        : 'wide'
      : roll < 0.45
        ? 'wide'
        : 'snap'
    const duration =
      type === 'lockup' ? 0.35 + this.rng() * 0.4 : 0.7 + this.rng() * 0.9
    this.mistake = {
      type,
      duration,
      t: duration,
      strength: 1,
      side: this.rng() < 0.5 ? -1 : 1,
    }
  }

  // --- standing start ---
  _launch(dt: number, ctx: RaceContext): void {
    const veh = this.vehicle
    this.launchTimer += dt
    const launchThrottle = this.persona.launchThrottle ?? 1
    const go =
      this.persona.reaction +
      this.launchJump +
      this.gridIndex * 0.012 +
      (1 - launchThrottle)

    const s = veh.trackS
    const target = this._clearLane(
      this.lineAt(s + 14) * 0.35 + veh.trackLateral * 0.65,
      ctx,
      this.lineLimit,
    )
    this.lateralBias = lerp(this.lateralBias, target, 1 - Math.exp(-dt * 4))
    this.circuit.pointAt(s + 16, this.lateralBias, 0, _v)
    const delta = pursuitAngle(veh, _v, 6)
    // Low-pass the launch steering so grid corrections never twitch the wheel.
    this._steer = lerp(
      this._steer,
      clamp(delta / veh.cfg.maxSteerAngle, -1, 1) * 0.6,
      1 - Math.exp(-dt * 3),
    )
    const steer = this._steer

    if (veh.speed >= ctx.aheadSpeedLimit) {
      veh.setControls({ steer, throttle: 0, brake: 0.85 })
      return
    }
    if (this.launchTimer < go) {
      veh.setControls({
        steer,
        throttle: 0.3,
        brake: 0.9,
      })
      return
    }
    const t = this.launchTimer - go
    const throttle =
      clamp(0.62 + t * (1.4 + this.persona.skill), 0, 1) * launchThrottle
    this._throttle = throttle
    veh.setControls({ steer, throttle, brake: 0 })
  }
}

interface OpponentFieldOptions {
  barriers?: BarrierContacts
  groundProbe?: VehicleGroundProbe
  circuit: AICircuit
  scene: THREE.Object3D
  entries: GridEntry[]
  playerIndex?: number
  playerLivery?: number
  detail?: DetailLevel
}

export class OpponentField {
  private readonly barriers?: BarrierContacts
  private readonly contacts = new Set<Vehicle>()
  playerImpactSpeed = 0
  circuit: AICircuit
  scene: THREE.Object3D
  cars: OpponentCar[]
  playerIndex: number
  detail: DetailLevel
  line: RacingLine
  profile: SpeedProfile

  constructor({
    circuit,
    scene,
    entries,
    playerIndex = 0,
    playerLivery = 0,
    detail = 'medium',
    barriers,
    groundProbe,
  }: OpponentFieldOptions) {
    this.circuit = circuit
    this.barriers = barriers
    this.scene = scene
    this.cars = []
    this.playerIndex = playerIndex
    this.detail = detail

    const probe = new Vehicle({ circuit })
    this.line = racingLineFor(circuit)
    this.profile = speedProfileFor(circuit, probe, { line: this.line })

    entries.forEach((entry, i) => {
      const vehicle = new Vehicle({
        circuit,
        groundProbe,
        player: i === playerIndex,
      })
      const slot = circuit.gridSlot(i)
      vehicle.reset({ s: slot.s, lateral: slot.lateral })

      const model = this.createModel(entry, i, playerLivery)
      scene.add(model.group)

      const ai = this.createAi(vehicle, entry, i, entries.length)
      this.cars.push({
        entry,
        vehicle,
        model,
        previousPosition: vehicle.position.clone(),
        previousRotation: vehicle.quaternion.clone(),
        previousWheelSpin: vehicle.wheelSpin.slice(),
        previousYaw: vehicle.yaw,
        previousSpeed: vehicle.speed,
        ai,
        index: i,
        distance: 0,
        lastS: vehicle.trackS,
      })
    })
    this.activeCars.push(...this.cars)
  }

  createModel(entry: GridEntry, index: number, livery = 0): CarModel {
    const paint = index === this.playerIndex ? withLivery(entry, livery) : entry
    const model = entry.team.model.createCar(
      paint,
      index === this.playerIndex ? 'high' : this.detail,
      entry.seat,
      index !== this.playerIndex,
    )
    if (index === this.playerIndex) {
      model.wheels?.setTyreSegments(72)
      for (const tyre of model.wheels?.tyreMaterials ?? []) {
        tyre.normalScale.multiplyScalar(1.12)
        tyre.sheenColor.setHex(0x24262a)
      }

      // Keep the livery's painted finish while broadening its sharpest glints.
      const { paint: body, paintSecondary: trim } = model.materials
      body.clearcoat = 0.88
      body.clearcoatNormalScale.multiplyScalar(0.72)
      body.specularIntensity = 0.88
      trim.clearcoat = 0.82
      trim.clearcoatRoughness = 0.085
    }
    return model
  }

  createAi(
    vehicle: Vehicle,
    entry: GridEntry,
    index: number,
    fieldSize: number,
  ): AIDriver | null {
    if (index === this.playerIndex) return null
    return new AIDriver({
      vehicle,
      circuit: this.circuit,
      profile: this.profile,
      line: this.line,
      seed: entry.index,
      name: entry.driver.code,
      gridIndex: index,
      driverRank: entry.index,
      fieldSize,
    })
  }

  readonly activeCars: OpponentCar[] = []
  setActive(indices: number[]) {
    this.activeCars.length = 0
    for (const index of indices) this.activeCars.push(this.cars[index])
    for (const car of this.cars)
      car.model.group.visible = this.activeCars.includes(car)
  }

  get player(): OpponentCar {
    return this.cars[this.playerIndex]
  }

  setPlayerAutopilot(enabled: boolean): void {
    const c = this.cars[this.playerIndex]
    if (!c) return
    if (enabled && !c.ai) {
      c.ai = new AIDriver({
        vehicle: c.vehicle,
        circuit: this.circuit,
        profile: this.profile,
        line: this.line,
        seed: c.entry.index,
        name: c.entry.driver.code,
        gridIndex: this.playerIndex,
        driverRank: c.entry.index,
        fieldSize: this.cars.length,
      })
    } else if (!enabled && c.ai) {
      c.ai = null
    }
  }

  update(dt: number): void {
    const cars = this.activeCars

    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]
      const ai = c.ai
      if (ai) {
        ai.distance = c.distance
        ai.stalledTime =
          ai.launched && c.vehicle.speed < 1 ? ai.stalledTime + dt : 0
        if (ai.stalledTime > 3 && this._recoverStalled(ai)) {
          c.previousPosition.copy(c.vehicle.position)
          c.previousYaw = c.vehicle.yaw
        }
        ai.update(dt, cars)
      }
      c.vehicle.step(dt)
    }

    this.contacts.clear()
    this.playerImpactSpeed = 0
    this._resolveBarriers()
    this._separate()
    this._resolveBarriers()
    for (const car of this.contacts) car.syncContact()
    this._trackProgress()
  }

  // A spun car can pin an entire queue against the barrier. Rejoin at the same
  // lap distance only when there is a clear lane and no fast approach.
  private _recoverStalled(ai: AIDriver): boolean {
    const v = ai.vehicle
    const edge = this.circuit.halfWidth - 1.5
    const side = Math.sign(v.trackLateral) || 1
    const length = this.circuit.length
    for (const lateral of [
      side * edge,
      side * edge * 0.5,
      0,
      -side * edge * 0.5,
      -side * edge,
    ]) {
      const clear = this.activeCars.every((car) => {
        const other = car.vehicle
        if (other === v) return true
        const ds = wrapDelta(v.trackS, other.trackS, length)
        if (ds > 11 || ds < -10 - other.speed * 1.5) return true
        return Math.abs(other.trackLateral - lateral) > 4.5
      })
      if (!clear) continue
      v.reset({ s: v.trackS, lateral, preserveHeat: true })
      ai.lateralBias = lateral
      ai.mode = 'race'
      ai.launched = false
      ai.launchTimer = ai.stalledTime = ai.tactical = 0
      ai.attackTimer = ai.defendTimer = ai._steer = ai._brake = ai._throttle = 0
      return true
    }
    return false
  }

  _trackProgress(): void {
    const L = this.circuit.length
    for (const c of this.activeCars) {
      const s = c.vehicle.trackS
      const ds = wrapDelta(c.lastS, s, L)
      c.distance += ds
      c.lastS = s
    }
  }

  // --- contact ---
  private _resolveBarriers(): void {
    if (!this.barriers) return
    for (const car of this.activeCars) {
      const { x, z } = car.previousPosition
      const speed = this.barriers.resolve(car.vehicle, x, z, car.previousYaw)
      if (speed === null) continue
      this.contacts.add(car.vehicle)
      if (car.index === this.playerIndex)
        this.playerImpactSpeed = Math.max(this.playerImpactSpeed, speed)
    }
  }

  _separate(): void {
    const cars = this.activeCars
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i]
      const A = a.vehicle
      const ca = Math.cos(A.yaw)
      const sa = Math.sin(A.yaw)
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j]
        const B = b.vehicle
        if (Math.abs(B.position.y - A.position.y) > 2) continue
        const dx = B.position.x - A.position.x
        const dz = B.position.z - A.position.z
        const px = b.previousPosition.x - a.previousPosition.x
        const pz = b.previousPosition.z - a.previousPosition.z
        if (
          Math.min(dx, px) > 7 ||
          Math.max(dx, px) < -7 ||
          Math.min(dz, pz) > 7 ||
          Math.max(dz, pz) < -7
        )
          continue
        const cb = Math.cos(B.yaw)
        const sb = Math.sin(B.yaw)

        let contact: ReturnType<typeof circleHit>
        let armA = 0
        let armB = 0
        for (const hm of HULL) {
          for (const hk of HULL) {
            const ox = sb * hk.z - sa * hm.z
            const oz = cb * hk.z - ca * hm.z
            const hit = circleHit(
              px + ox,
              pz + oz,
              dx + ox,
              dz + oz,
              hm.r + hk.r,
              ca,
              -sa,
            )
            if (
              !hit ||
              (contact &&
                (hit.time > contact.time ||
                  (hit.time === contact.time && hit.depth <= contact.depth)))
            )
              continue
            contact = hit
            armA = hm.z
            armB = hk.z
          }
        }
        if (!contact) continue

        const { nx, nz, depth } = contact
        const push = (depth + 0.01) * 0.5
        A.displace(-nx * push, -nz * push)
        B.displace(nx * push, nz * push)
        this.contacts.add(A)
        this.contacts.add(B)

        const avx = -sa * A.u + ca * A.v
        const avz = -ca * A.u - sa * A.v
        const bvx = -sb * B.u + cb * B.v
        const bvz = -cb * B.u - sb * B.v
        const vn = (bvx - avx) * nx + (bvz - avz) * nz
        if (vn >= 0) continue
        if (a.index === this.playerIndex || b.index === this.playerIndex)
          this.playerImpactSpeed = Math.max(this.playerImpactSpeed, -vn)
        const impulse = -1.08 * vn * 0.5
        const drag = clamp(0.1 + -vn * 0.015, 0.1, 0.45)
        A.u += (sa * nx + ca * nz) * impulse
        A.v -= (ca * nx - sa * nz) * impulse
        B.u -= (sb * nx + cb * nz) * impulse
        B.v += (cb * nx - sb * nz) * impulse
        A.u *= 1 - drag
        A.v *= 1 - drag
        B.u *= 1 - drag
        B.v *= 1 - drag
        A.yawRate = clamp(
          A.yawRate - armA * impulse * (nx * ca - nz * sa) * 0.06,
          -2.2,
          2.2,
        )
        B.yawRate = clamp(
          B.yawRate + armB * impulse * (nx * cb - nz * sb) * 0.06,
          -2.2,
          2.2,
        )
      }
    }
  }

  // --- presentation ---
  savePoses(): void {
    for (const c of this.activeCars) {
      c.previousPosition.copy(c.vehicle.position)
      c.previousRotation.copy(c.vehicle.quaternion)
      for (let i = 0; i < 4; i++)
        c.previousWheelSpin[i] = c.vehicle.wheelSpin[i]
      c.previousYaw = c.vehicle.yaw
      c.previousSpeed = c.vehicle.speed
    }
  }

  syncModels(alpha = 1): void {
    this.syncModelTransforms(alpha)
    this.syncModelParts(alpha)
  }

  private poseBlend(c: OpponentCar, alpha: number): number {
    // Never interpolate across a teleport or a grid reset.
    return alpha < 1 &&
      c.previousPosition.distanceToSquared(c.vehicle.position) < 16
      ? alpha
      : 1
  }

  syncModelTransforms(alpha = 1): void {
    for (const c of this.activeCars) {
      const v = c.vehicle
      const m = c.model
      const blend = this.poseBlend(c, alpha)
      m.group.position.lerpVectors(c.previousPosition, v.position, blend)
      m.group.quaternion.slerpQuaternions(
        c.previousRotation,
        v.quaternion,
        blend,
      )
    }
  }

  syncModelParts(alpha = 1): void {
    const wheelSpin = [0, 0, 0, 0]
    for (const c of this.activeCars) {
      if (!c.model.group.visible) continue
      const v = c.vehicle
      const far = c.model.far
      const m = far?.group.visible ? far : c.model
      const steer = v.steerAngle()
      if (m === far) {
        m.wheels.setSteer(steer)
      } else {
        m.setSteer(steer, v.controls.steer)
        m.driver.setGear(v.gear)
      }
      const blend = this.poseBlend(c, alpha)
      for (let i = 0; i < 4; i++) {
        wheelSpin[i] = THREE.MathUtils.lerp(
          c.previousWheelSpin[i],
          v.wheelSpin[i],
          blend,
        )
      }
      m.setWheelSpin(wheelSpin)
      m.setSuspension(v.suspension)
      m.setDRS(v.drsBlend)
      const heat = clamp(
        (Math.max(
          v.brakeTemp[0],
          v.brakeTemp[1],
          v.brakeTemp[2],
          v.brakeTemp[3],
        ) -
          430) /
          600,
        0,
        1,
      )
      m.setBrakeHeat(heat)
    }
  }

  dispose(): void {
    for (const c of this.cars) {
      this.scene.remove(c.model.group)
      c.model.dispose()
    }
  }
}
