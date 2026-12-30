/** Per-driver AI policy: pure-pursuit steering, predictive braking, and racecraft built from real lateral objectives and personas. */

import * as THREE from 'three'
import { clamp, lerp } from 'tinker-share/lib/math'
import { makeRng, hashSeed, type Rng } from 'tinker-share/lib/textures/noise'
import { wrapDelta } from '../rules'
import type { Vehicle } from './vehicle'
import {
  CAR_HALF_WIDTH,
  dragDecel,
  racingLineFor,
  sampleProfile,
  speedProfileFor,
  type AICircuit,
  type RacingLine,
  type SpeedProfile,
} from './racingLine'

const PASS_PREDICTION_TIMES = [0, 0.5, 1] as const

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

/** Structural view of a field entry, so the driver does not depend on the field class. */
type Rival = Vehicle | { vehicle: Vehicle; distance?: number }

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
