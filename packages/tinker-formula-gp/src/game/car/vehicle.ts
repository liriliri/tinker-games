/** Vehicle dynamics: planar surge/sway/yaw body over a heave/pitch/roll sprung mass, with Pacejka combined-slip tyres, ground-effect aero, a fuel-limited V6 hybrid, LSD and brakes. Frame: F = (-sin psi, 0, -cos psi), R = (cos psi, 0, -sin psi); u runs along F, v along R, yaw rate r > 0 turns LEFT, steer delta > 0 turns RIGHT, wheels are always [FL, FR, RL, RR], and `position` is the model origin while dynamics run at the real CG `cgBehind` metres behind it (45/55 split). */

import * as THREE from 'three'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { makeRng, hashSeed } from 'tinker-share/lib/textures/noise'

interface PacejkaConfig {
  B: number
  C: number
  E: number
}

interface AssistsConfig {
  traction: number
  abs: number
  stability: number
}

interface VehicleConfig {
  // ---- mass and geometry ----
  mass: number
  unsprungPerCorner: number
  inertiaYaw: number
  inertiaPitch: number
  inertiaRoll: number
  wheelbase: number
  frontAxle: number
  rearAxle: number
  cgBehind: number
  trackFront: number
  trackRear: number
  cgHeight: number
  rollCentreFront: number
  rollCentreRear: number
  antiDive: number
  antiSquat: number
  wheelRadius: number
  wheelInertia: number

  // ---- aerodynamics ----
  rho: number
  clA: number
  cdA: number
  aeroBalance: number
  rideHeightFront: number
  rideHeightRear: number
  groundEffectGain: number
  groundEffectScale: number
  floorStallHeight: number
  rakeBalanceGain: number
  drsDragDrop: number
  drsDownforceDrop: number
  drsBalanceShift: number
  yawDamping: number
  dirtyAirDownforce: number
  dirtyAirBalance: number
  slipstreamDrag: number

  // ---- suspension ----
  springFront: number
  springRear: number
  bumpFront: number
  reboundFront: number
  bumpRear: number
  reboundRear: number
  arbFront: number
  arbRear: number
  bumpStopGap: number
  bumpStopRate: number
  droopLimit: number
  tyreRateFront: number
  tyreRateRear: number
  tyreDamping: number

  // ---- tyres ----
  muFront: number
  muRear: number
  muLongBonus: number
  loadRefFront: number
  loadRefRear: number
  loadExponent: number
  peakSlipRatio: number
  peakSlipAngle: number
  pacejka: PacejkaConfig
  relaxLong: number
  relaxLat: number
  toeFront: number
  toeRear: number
  ackermann: number
  camberGain: number
  tyreOptTemp: number
  tyreTempWindow: number
  tyreColdGrip: number
  tyrePressureCold: number
  tyrePressureOpt: number
  muBase: number

  // ---- powertrain ceiling ----
  maxTorque: number

  // ---- powertrain ----
  redline: number
  idleRpm: number
  shiftRpm: number
  fuelLhv: number
  thermalEfficiency: number
  engineFrictionBase: number
  engineFrictionRpm: number
  engineBrake: number
  gearRatios: number[]
  finalDrive: number
  driveEfficiency: number
  shiftTime: number
  turboLag: number
  turboAntiLag: number

  // ---- ERS ----
  ersPowerW: number
  ersCapacityJ: number
  ersDeployPerLapJ: number
  ersHarvestKPerLapJ: number
  ersHarvestPowerW: number
  mguHHarvestW: number

  // ---- differential ----
  diffPreload: number
  diffPowerRamp: number
  diffCoastRamp: number
  diffViscous: number

  // ---- brakes ----
  brakeTorqueFront: number
  brakeTorqueRear: number
  brakeBias: number
  brakeOptTemp: number
  brakeColdTemp: number
  brakeFadeTemp: number
  brakeColdFactor: number

  // ---- steering ----
  maxSteerAngle: number
  steerSpeedFalloff: number

  // ---- surfaces ----
  kerbWidth: number
  kerbGrip: number
  runoffGrip: number
  gravelGrip: number
  grassGrip: number
  roadRoughness: number

  // ---- what the AI is allowed to BELIEVE about this car ----
  aeroEffectiveProfile: number
  gripEffectiveProfile: number

  // ---- assists (default: medium) ----
  assists: AssistsConfig
}

type VehicleConfigInput = Partial<Omit<VehicleConfig, 'assists'>> & {
  assists?: Partial<AssistsConfig>
}

interface VehicleControls {
  steer: number
  throttle: number
  brake: number
  drs: boolean
  ers: boolean
}

const NEUTRAL_CONTROLS: VehicleControls = {
  steer: 0,
  throttle: 0,
  brake: 0,
  drs: false,
  ers: false,
}

interface VehicleWake {
  dirty: number
  tow: number
}

export interface VehicleCircuitSample {
  tangent: THREE.Vector3
  banking: number
  curvature: number
}

export interface VehicleGroundSample {
  height: number
  grass: number
  gravel: number
}

export type VehicleSurface = 'track' | 'kerb' | 'runoff' | 'gravel' | 'grass'

export type VehicleGroundProbe = (
  s: number,
  lateral: number,
  out: VehicleGroundSample,
) => void

export interface TrackOffset {
  s: number
  lateral: number
}

export interface VehicleCircuit {
  readonly length: number
  readonly halfWidth: number
  sampleAt(s: number, out?: VehicleCircuitSample): VehicleCircuitSample
  pointAt(
    s: number,
    lateral: number,
    lift?: number,
    out?: THREE.Vector3,
  ): THREE.Vector3
  wrapS(s: number): number
  nearest(position: THREE.Vector3, hintS?: number): TrackOffset
}

interface VehicleOptions {
  player?: boolean
  circuit?: VehicleCircuit | null
  config?: VehicleConfigInput
  groundProbe?: VehicleGroundProbe
}

export interface VehicleResetOptions {
  preserveHeat?: boolean
  s?: number
  lateral?: number
  speed?: number
}

interface VehicleTelemetry {
  speed: number
  speedKph: number
  rpm: number
  rpmNorm: number
  gear: number
  throttle: number
  brake: number
  steer: number
  drs: boolean
  drsBlend: number
  drsAvailable: boolean
  ers: number
  ersDeployedLap: number
  ersPower: number
  boost: number
  gLat: number
  gLong: number
  gVert: number
  wheelSpin: number[]
  wheelOmega: number[]
  suspension: number[]
  slipRatio: number[]
  slipAngle: number[]
  tyreTemp: number[]
  tyreCarcass: number[]
  tyrePressure: number[]
  wheelLoad: number[]
  brakeTemp: number[]
  lockup: number[]
  onTrack: boolean
  airborne: boolean
  kerb: number
  trackS: number
  trackLateral: number
  rideHeightFront: number
  rideHeightRear: number
  rake: number
  downforce: number
  drag: number
  aeroBalance: number
  dirtyAir: number
  slipstream: number
  understeer: number
  tcCut: number
  absActive: number
  brakeBias: number
}

const G = 9.81
const LOW_SPEED_CONTACT_FADE = 4 // m/s
const LOW_SPEED_CONTACT_DAMPING = 0.3 // per m/s of tread slip

/** Expand per-axle values to the four wheels in [FL, FR, RL, RR] order. */
function perWheel(front: number, rear: number): number[] {
  return [front, front, rear, rear]
}
const PLAYER_STEER_LATERAL_ACCEL = 17 // m/s², reference for the steering envelope
const PLAYER_STEER_UNDERSTEER = 0.0004 // s²/m, allowance for tyre slip

const DEFAULT_CONFIG: VehicleConfig = {
  // ---- mass and geometry ----
  mass: 852, // kg, car + driver + mid-stint fuel
  unsprungPerCorner: 20, // kg — wheel, tyre, upright, brake, half the links
  inertiaYaw: 1150, // kg m^2
  inertiaPitch: 900,
  inertiaRoll: 112,
  wheelbase: 3.6,
  frontAxle: 1.62, // model origin -> front axle (chassis.js geometry)
  rearAxle: 1.98, // model origin -> rear axle
  cgBehind: 0.36, // CG sits this far behind the model origin -> 45/55
  trackFront: 1.62,
  trackRear: 1.56,
  cgHeight: 0.285,
  rollCentreFront: 0.03,
  rollCentreRear: 0.065,
  antiDive: 0.22, // fraction of front load transfer taken by the links
  antiSquat: 0.32,
  wheelRadius: 0.36, // unloaded
  wheelInertia: 1.45, // kg m^2 incl. disc, upright and driveshaft share

  // ---- aerodynamics ----
  // F = 0.5 rho C v^2; clA ~ 4.9 and cdA ~ 1.28 give ~5 g at 300 km/h and ~335 km/h terminal speed on the available power.
  rho: 1.225,
  clA: 4.9,
  cdA: 1.28,
  aeroBalance: 0.445, // fraction of downforce carried by the front axle
  rideHeightFront: 0.028, // static, metres (plank to road)
  rideHeightRear: 0.078,
  groundEffectGain: 0.42, // extra clA as the floor is sealed to the road
  groundEffectScale: 0.055,
  floorStallHeight: 0.01, // below this the floor stalls and downforce collapses
  rakeBalanceGain: 1.3, // aero balance shift per metre of rake change
  drsDragDrop: 0.235,
  drsDownforceDrop: 0.205,
  drsBalanceShift: 0.045, // DRS unloads the rear wing -> balance moves forward
  yawDamping: 260, // Nm per (rad/s) per (m/s) — aero weathervaning
  dirtyAirDownforce: 0.42, // downforce lost directly behind another car
  dirtyAirBalance: 0.055, // front wing suffers most -> understeer
  slipstreamDrag: 0.3,

  // ---- suspension ----
  springFront: 260000, // N/m at the wheel
  springRear: 190000,
  bumpFront: 7000, // Ns/m at the wheel
  reboundFront: 12000,
  bumpRear: 6000,
  reboundRear: 10000,
  arbFront: 40000, // N/m of roll-only wheel rate
  arbRear: 24000,
  bumpStopGap: 0.022, // travel before the packer takes over
  bumpStopRate: 1.2e6,
  droopLimit: 0.045,
  tyreRateFront: 260000, // carcass vertical rate
  tyreRateRear: 240000,
  tyreDamping: 2200,

  // ---- tyres ----
  muFront: 1.64,
  muRear: 1.7, // wider rear slick
  muLongBonus: 1.06, // longitudinal grip exceeds lateral slightly
  loadRefFront: 3100, // N at which mu = muFront
  loadRefRear: 3600,
  loadExponent: 0.135, // mu ~ (Fz/Fzref)^-loadExponent
  peakSlipRatio: 0.105,
  peakSlipAngle: 0.108, // tan(alpha) at peak — about 6.2 deg
  pacejka: { B: 7.4, C: 1.58, E: 0.94 },
  relaxLong: 0.28, // relaxation lengths, metres
  relaxLat: 0.45,
  toeFront: -0.0016, // radians, negative = toe-out
  toeRear: 0.0022,
  ackermann: 0.16,
  camberGain: 0.55, // grip lost per radian of body roll on the outside
  tyreOptTemp: 100, // deg C, surface
  tyreTempWindow: 30,
  tyreColdGrip: 0.8,
  tyrePressureCold: 1.55, // bar
  tyrePressureOpt: 1.85,
  muBase: 1.0, // global grip scale

  // ---- powertrain ceiling ----
  maxTorque: 605,

  // ---- powertrain ----
  redline: 15000,
  idleRpm: 4200,
  shiftRpm: 14600,
  fuelLhv: 43.0e6, // J/kg
  thermalEfficiency: 0.47,
  engineFrictionBase: 14, // Nm
  engineFrictionRpm: 0.0021,
  engineBrake: 58, // Nm of overrun braking at redline
  gearRatios: [5.06, 4.34, 3.73, 3.21, 2.76, 2.38, 2.06, 1.8],
  finalDrive: 3.3,
  driveEfficiency: 0.955,
  shiftTime: 0.042, // seconds of torque cut
  turboLag: 0.34, // spool time constant, seconds
  turboAntiLag: 0.09, // with the MGU-H spinning the compressor

  // ---- ERS ----
  ersPowerW: 120000, // MGU-K, regulation limit
  ersCapacityJ: 4.0e6,
  ersDeployPerLapJ: 4.0e6,
  ersHarvestKPerLapJ: 2.0e6,
  ersHarvestPowerW: 120000,
  mguHHarvestW: 45000, // from exhaust energy, straight to the battery

  // ---- differential ----
  diffPreload: 90, // Nm
  diffPowerRamp: 0.52, // fraction of drive torque available as lock
  diffCoastRamp: 0.24,
  diffViscous: 22, // Nm per rad/s of cross-axle speed difference

  // ---- brakes ----
  brakeTorqueFront: 11000, // Nm across the axle at full pedal, hot
  brakeTorqueRear: 7000,
  brakeBias: 0.585,
  brakeOptTemp: 620, // carbon: cold below ~350, fade above ~1000
  brakeColdTemp: 340,
  brakeFadeTemp: 1020,
  brakeColdFactor: 0.55,

  // ---- steering ----
  maxSteerAngle: 0.32, // radians at the road wheel
  steerSpeedFalloff: 0.55,

  // ---- surfaces ----
  kerbWidth: 1.15,
  kerbGrip: 0.86,
  runoffGrip: 0.88,
  gravelGrip: 0.59,
  grassGrip: 0.62,
  roadRoughness: 1.0, // scales the baked bump profile

  // ---- what the AI is allowed to BELIEVE about this car ----
  // Calibration for `corneringLimit()` only, fitted to sustained cornering rather than peak aero and grip.
  aeroEffectiveProfile: 0.24, // fraction of `clA` the car really makes in a corner
  gripEffectiveProfile: 0.8, // fraction of the closed-form axle-average mu

  // ---- assists (default: medium) ----
  assists: { traction: 0.5, abs: 0.5, stability: 0.35 },
}

interface MfCalibration {
  B: number
  C: number
  E: number
  peakX: number
  inv: number
}

function rawMF(x: number, B: number, C: number, E: number): number {
  const Bx = B * x
  return Math.sin(C * Math.atan(Bx - E * (Bx - Math.atan(Bx))))
}

function calibrateMF({ B, C, E }: PacejkaConfig): MfCalibration {
  let peakX = 0.1,
    peakY = 0
  for (let i = 1; i <= 400; i++) {
    const x = i * 0.005
    const y = rawMF(x, B, C, E)
    if (y > peakY) {
      peakY = y
      peakX = x
    }
  }
  return { B, C, E, peakX, inv: 1 / peakY }
}

function mf(rho: number, k: MfCalibration): number {
  return rawMF(rho * k.peakX, k.B, k.C, k.E) * k.inv
}

// Deterministic road profile for straight-line shimmer; allocation-free at 240 Hz.

const BUMP_NODES = 512 // along the lap, ~ every 9 m on a 4.5 km circuit
const BUMP_BANDS = 8 // across the track
const BUMP_TABLE: Float32Array = (() => {
  const rng = makeRng(hashSeed('physics/road-profile'))
  const t = new Float32Array(BUMP_NODES * BUMP_BANDS)
  for (let i = 0; i < t.length; i++) t[i] = rng() * 2 - 1
  return t
})()

const wrapIndex = (i: number, n: number): number => ((i % n) + n) % n

function gearRpm(wheelOmega: number, ratio: number): number {
  return (Math.abs(wheelOmega * ratio) * 60) / (2 * Math.PI)
}

function bumpAt(sNorm: number, band: number): number {
  const x = sNorm * BUMP_NODES
  const i0 = wrapIndex(Math.floor(x), BUMP_NODES)
  const i1 = (i0 + 1) % BUMP_NODES
  const f = x - Math.floor(x)
  const b0 = wrapIndex(Math.floor(band), BUMP_BANDS)
  const b1 = (b0 + 1) % BUMP_BANDS
  const g = band - Math.floor(band)
  const a = lerp(
    BUMP_TABLE[i0 * BUMP_BANDS + b0],
    BUMP_TABLE[i1 * BUMP_BANDS + b0],
    f,
  )
  const b = lerp(
    BUMP_TABLE[i0 * BUMP_BANDS + b1],
    BUMP_TABLE[i1 * BUMP_BANDS + b1],
    f,
  )
  return lerp(a, b, g)
}

// Kerb cross-section, matching the ribbon profile built by track/circuit.js.
const KERB_PROFILE: readonly (readonly [number, number])[] = [
  [0.0, 0.005],
  [0.35, 0.075],
  [0.86, 0.105],
  [1.15, 0.055],
  [1.5, -0.05],
]

function kerbHeight(t: number): number {
  if (t <= 0) return 0
  for (let i = 1; i < KERB_PROFILE.length; i++) {
    const [x1, y1] = KERB_PROFILE[i]
    if (t <= x1) {
      const [x0, y0] = KERB_PROFILE[i - 1]
      return lerp(y0, y1, (t - x0) / (x1 - x0))
    }
  }
  return -0.05
}

function mechanicalTorque(rpm: number): number {
  const n = rpm / 1000
  if (n < 4) return 260 + n * 40
  if (n < 6) return 420 + (n - 4) * 70
  if (n < 8) return 560 + (n - 6) * 15
  if (n < 10.5) return 590 + (n - 8) * 6
  if (n < 13) return 605 - (n - 10.5) * 16
  return 565 - (n - 13) * 45
}

function fuelFlowKgPerHour(rpm: number): number {
  return rpm > 10500 ? 100 : 0.009 * rpm + 5.5
}

function brakeFriction(temp: number, cfg: VehicleConfig): number {
  if (temp < cfg.brakeColdTemp) {
    return lerp(
      cfg.brakeColdFactor,
      1,
      clamp(temp / cfg.brakeColdTemp, 0, 1) ** 2,
    )
  }
  if (temp < cfg.brakeOptTemp) return 1
  return lerp(
    1,
    0.62,
    clamp(
      (temp - cfg.brakeOptTemp) / (cfg.brakeFadeTemp - cfg.brakeOptTemp),
      0,
      1,
    ),
  )
}

interface TrackSample extends VehicleCircuitSample {
  position: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
  s: number
  racing: number
}

interface WheelSurface {
  h: number
  grip: number
  drag: number
  kerb: number
  kind: VehicleSurface
}

const _F = new THREE.Vector3()
const _R = new THREE.Vector3()
const _euler = new THREE.Euler(0, 0, 0, 'YXZ')
// Scratch buffers — the 240 Hz substep must not allocate.
const _susp = [0, 0, 0, 0]
const _defl = [0, 0, 0, 0]
const _deflVel = [0, 0, 0, 0]
const _brakeT = [0, 0, 0, 0]
const _wheelSurf: WheelSurface[] = [
  { h: 0, grip: 1, drag: 0, kerb: 0, kind: 'track' },
  { h: 0, grip: 1, drag: 0, kerb: 0, kind: 'track' },
  { h: 0, grip: 1, drag: 0, kerb: 0, kind: 'track' },
  { h: 0, grip: 1, drag: 0, kerb: 0, kind: 'track' },
]
const _sample: TrackSample = {
  position: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  right: new THREE.Vector3(),
  up: new THREE.Vector3(),
  s: 0,
  curvature: 0,
  banking: 0,
  racing: 0,
}
const _surf = new THREE.Vector3()

export class Vehicle {
  circuit: VehicleCircuit | null | undefined
  cfg: VehicleConfig

  af!: number
  ar!: number
  frontMassFraction!: number
  sprungMass!: number
  cornerX!: number[]
  cornerZ!: number[]
  springRate!: number[]
  tyreRate!: number[]
  muNominal!: number[]
  loadRef!: number[]
  staticLoad!: number[]
  staticSpring!: number[]
  tyreStatic!: number[]

  position: THREE.Vector3
  quaternion: THREE.Quaternion
  _cg: THREE.Vector3

  yaw = 0
  yawRate = 0
  u = 0
  v = 0

  heave = 0
  heaveVel = 0
  pitchBody = 0
  pitchVel = 0 // +ve = nose up
  rollBody = 0
  rollVel = 0 // +ve = right side down
  wheelZ = [0, 0, 0, 0] // unsprung travel, +ve = up
  wheelZVel = [0, 0, 0, 0]

  pitch = 0
  roll = 0

  gear = 1
  rpm!: number
  boost = 0
  ers!: number
  ersLapDeployed = 0
  ersLapHarvested = 0
  drsAvailable = false
  drsActive = false
  drsBlend = 0
  wake: VehicleWake = { dirty: 0, tow: 0 }

  controls: VehicleControls = { ...NEUTRAL_CONTROLS }

  wheelSpin = [0, 0, 0, 0]
  wheelOmega = [0, 0, 0, 0]
  wheelLoad = [0, 0, 0, 0]
  slipRatio = [0, 0, 0, 0]
  slipAngle = [0, 0, 0, 0]
  tanAlpha = [0, 0, 0, 0] // relaxed lateral slip state
  tyreForceX = [0, 0, 0, 0]
  tyreForceY = [0, 0, 0, 0]
  tyreTemp = [85, 85, 85, 85] // surface, deg C
  tyreCore = [80, 80, 80, 80]
  tyreCarcass = [70, 70, 70, 70]
  tyrePressure!: number[]
  brakeTemp = [320, 320, 320, 320]
  lockup = [0, 0, 0, 0]
  suspension = [0, 0, 0, 0] // compression, metres (visual)
  surfaceGrip = [1, 1, 1, 1]
  kerbContact = 0

  gLat = 0
  gLong = 0
  gVert = 1
  understeer = 0
  trackS = 0
  trackLateral = 0
  onTrack = true
  airborne = false

  private readonly player: boolean
  private readonly groundProbe?: VehicleGroundProbe
  private readonly groundWheels = Array.from({ length: 4 }, () => ({
    height: 0,
    grass: 0,
    gravel: 0,
  }))
  private groundHeight: number | undefined
  private groundPitch = 0
  private groundRoll = 0
  readonly wheelSurface: VehicleSurface[] = ['track', 'track', 'track', 'track']

  telemetry: VehicleTelemetry = {} as VehicleTelemetry
  _mfLong: MfCalibration
  _shiftTimer = 0
  _shiftLock = 0
  private brakeHeld = false
  private reverseHold = 0
  private reverseStopping = false
  _tcCut = 0
  _absRelease = [0, 0, 0, 0]
  _lastS = 0
  _downforce = 0
  _drag = 0
  _aeroFront = 0
  _aeroRear = 0
  _rideFront!: number
  _rideRear!: number

  _aeroBalance: number | undefined = undefined
  _yawDamp: number | undefined = undefined
  _mgukPower: number | undefined = undefined
  _ersDeploying = false
  _trackHeading: number | undefined = undefined
  _slope: number | undefined = undefined
  _curvature: number | undefined = undefined
  _halfWidth: number | undefined = undefined
  _kerbFade = 0

  constructor({
    circuit,
    config = {},
    groundProbe,
    player = false,
  }: VehicleOptions = {}) {
    this.player = player
    this.groundProbe = groundProbe
    this.circuit = circuit
    this.cfg = { ...DEFAULT_CONFIG, ...config } as VehicleConfig
    this.cfg.assists = player
      ? { traction: 0, abs: 0, stability: 0 }
      : { ...DEFAULT_CONFIG.assists, ...config.assists }
    this._deriveGeometry()

    this.position = new THREE.Vector3() // model origin, world
    this.quaternion = new THREE.Quaternion()
    this._cg = new THREE.Vector3() // real CG, world

    this.rpm = this.cfg.idleRpm
    this.ers = this.cfg.ersCapacityJ * 0.72
    this.tyrePressure = [
      this.cfg.tyrePressureOpt,
      this.cfg.tyrePressureOpt,
      this.cfg.tyrePressureOpt,
      this.cfg.tyrePressureOpt,
    ]
    this._mfLong = calibrateMF(this.cfg.pacejka)
    this._rideFront = this.cfg.rideHeightFront
    this._rideRear = this.cfg.rideHeightRear
  }

  _deriveGeometry(): void {
    const c = this.cfg
    this.af = c.frontAxle + c.cgBehind
    this.ar = c.rearAxle - c.cgBehind
    c.wheelbase = this.af + this.ar
    this.frontMassFraction = this.ar / c.wheelbase

    this.sprungMass = c.mass - 4 * c.unsprungPerCorner
    this.cornerX = [
      -c.trackFront / 2,
      c.trackFront / 2,
      -c.trackRear / 2,
      c.trackRear / 2,
    ]
    this.cornerZ = [this.af, this.af, -this.ar, -this.ar]
    this.springRate = perWheel(c.springFront, c.springRear)
    this.tyreRate = perWheel(c.tyreRateFront, c.tyreRateRear)
    this.muNominal = perWheel(c.muFront, c.muRear)
    this.loadRef = perWheel(c.loadRefFront, c.loadRefRear)

    const wf = this.frontMassFraction
    this.staticLoad = [
      c.mass * G * wf * 0.5,
      c.mass * G * wf * 0.5,
      c.mass * G * (1 - wf) * 0.5,
      c.mass * G * (1 - wf) * 0.5,
    ]
    this.staticSpring = this.staticLoad.map((f) => f - c.unsprungPerCorner * G)
    this.tyreStatic = this.staticLoad.map((f, i) => f / this.tyreRate[i])
  }

  // ---- lifecycle ----
  reset({
    s = 0,
    lateral = 0,
    speed = 0,
    preserveHeat = false,
  }: VehicleResetOptions = {}): this {
    const cfg = this.cfg
    const sm = this.circuit!.sampleAt(s, _sample)
    this.circuit!.pointAt(s, lateral, 0, this.position)
    this.yaw = Math.atan2(-sm.tangent.x, -sm.tangent.z)
    this.yawRate = 0
    this.u = speed
    this.v = 0
    this.trackS = this.circuit!.wrapS(s)
    this._lastS = this.trackS
    this.trackLateral = lateral
    this.setControls(NEUTRAL_CONTROLS)
    this.brakeHeld = false
    this.reverseHold = 0
    this.reverseStopping = false
    this.wheelSurface.fill('track')
    this.surfaceGrip.fill(1)

    this.heave = 0
    this.heaveVel = 0
    this.pitchBody = 0
    this.pitchVel = 0
    this.rollBody = 0
    this.rollVel = 0
    for (let i = 0; i < 4; i++) {
      this.wheelZ[i] = 0
      this.wheelZVel[i] = 0
      this.wheelOmega[i] = speed / cfg.wheelRadius
      this.wheelLoad[i] = this.staticLoad[i]
      this.slipRatio[i] = 0
      this.slipAngle[i] = 0
      this.tanAlpha[i] = 0
      this.suspension[i] = 0
      this.lockup[i] = 0
      if (!preserveHeat) {
        this.tyreTemp[i] = 88
        this.tyreCore[i] = 84
        this.tyreCarcass[i] = 72
        this.brakeTemp[i] = 340
      }
      this._absRelease[i] = 0
    }
    this.gear = this._gearForSpeed(speed)
    this.rpm = Math.max(cfg.idleRpm, this._gearedRpm())
    this.boost = speed > 20 ? 0.85 : 0
    this.gLat = 0
    this.gLong = 0
    this.gVert = 1
    this._shiftTimer = 0
    this._updateCg()
    this._trackHeading = this.yaw
    this._curvature = sm.curvature
    this.sampleGround()
    this._settleSuspension()
    this._syncPose(sm)
    this._updateTelemetry()
    return this
  }

  /** Spawn the sprung mass at rest equilibrium so a fresh car never bounces on its springs. */
  _settleSuspension(): void {
    const cfg = this.cfg
    const h = 1 / 240
    const dyaw = this._wrapAngle(this.yaw - (this._trackHeading ?? this.yaw))
    const cy = Math.cos(dyaw),
      sy = Math.sin(dyaw)
    for (let k = 0; k < 480; k++) {
      for (let i = 0; i < 4; i++) {
        const bx = this.cornerX[i],
          bz = this.cornerZ[i] - cfg.cgBehind
        const ground =
          this.groundHeight === undefined ? undefined : this.groundWheels[i]
        this._surfaceAt(
          (this.trackS ?? 0) + bz * cy + bx * sy,
          (this.trackLateral ?? 0) + bx * cy - bz * sy,
          _wheelSurf[i],
          ground,
        )
      }
      this._aero(h)
      this._vertical(h)
    }
    for (let i = 0; i < 4; i++)
      this.suspension[i] = clamp(this.suspension[i], -cfg.droopLimit, 0.06)
    this.heaveVel = 0
    this.pitchVel = 0
    this.rollVel = 0
    for (let i = 0; i < 4; i++) this.wheelZVel[i] = 0
  }

  setControls(c: Partial<VehicleControls>): void {
    Object.assign(this.controls, c)
  }

  setPlayerControls(
    controls: VehicleControls,
    dt: number,
    brakeHeld: boolean,
  ): void {
    const speed = this.speed
    const lock = this.steerLock(speed)
    const previous = this.controls.steer * lock
    // Give slow corners more lock and response, then blend back into the
    // high-speed envelope so steering stays progressive under braking.
    const roadSpeed = Math.max(1, speed)
    const frontGrip = Math.min(this.surfaceGrip[0], this.surfaceGrip[1])
    const pavedGrip = smoothstep(
      Math.max(this.cfg.grassGrip, this.cfg.gravelGrip),
      1,
      frontGrip,
    )
    const slowCorner = (1 - smoothstep(10, 28, roadSpeed)) * pavedGrip
    const corneringRate = lerp(0.72, 1.15, slowCorner)
    const lateralAccel = Math.min(
      PLAYER_STEER_LATERAL_ACCEL,
      roadSpeed * corneringRate,
    )
    const playerLock = Math.min(
      lock,
      Math.atan(
        lateralAccel *
          (this.cfg.wheelbase / (roadSpeed * roadSpeed) +
            PLAYER_STEER_UNDERSTEER),
      ),
    )
    const brakeReduction = lerp(0.25, 0.08, slowCorner)
    const target =
      controls.steer * playerLock * (1 - brakeReduction * controls.brake)
    const rate = 0.35 + playerLock * 2 + slowCorner * 0.3
    const angle = previous + clamp(target - previous, -rate * dt, rate * dt)
    this.setControls(controls)
    this.controls.steer = angle / lock

    const brakePressed = brakeHeld && !this.brakeHeld
    this.brakeHeld = brakeHeld
    const stopped = speed <= 0.5
    const forwardRequested = controls.throttle > 0.05
    if (this.gear > 0) {
      if (!stopped || !brakeHeld || forwardRequested) {
        this.reverseHold = 0
        return
      }
      // A press during forward movement remains a brake input through the stop.
      if (!brakePressed && this.reverseHold === 0) return
      this.reverseHold += dt
      if (this.reverseHold < 0.3) return
      this.reverseHold = 0
      this._engageGear(-1)
    }

    this.reverseStopping ||= !brakeHeld || forwardRequested
    if (this.reverseStopping) {
      if (stopped) {
        // Finish the stop before releasing the brake on an uphill verge.
        this.u = 0
        this._engageGear(1)
        this.reverseStopping = false
        if (!brakeHeld) this.controls.brake = 0
      } else {
        this.controls.throttle = 0
        this.controls.brake = 1
      }
      return
    }

    this.controls.throttle = controls.brake
    this.controls.brake = 0
  }

  get speed(): number {
    return Math.hypot(this.u, this.v)
  }
  get speedKph(): number {
    return this.speed * 3.6
  }

  steerLock(speed: number): number {
    const cfg = this.cfg
    const speedFactor = 1 - cfg.steerSpeedFalloff * clamp(speed / 85, 0, 1)
    const parkingLock = this.player ? 0.065 * (1 - smoothstep(8, 20, speed)) : 0
    return cfg.maxSteerAngle * speedFactor + parkingLock
  }

  steerAngle(): number {
    return this.controls.steer * this.steerLock(this.speed)
  }

  // ---- integration ----
  /** Advance the simulation; `dt` is the sim step (1/60) and the model substeps at a fixed 240 Hz. Damper and tyre-carcass forces are integrated implicitly so the vertical model cannot ring or explode on kerbs. */
  step(dt: number): void {
    if (!(dt > 0)) return
    const n = clamp(Math.round(dt * 240), 1, 8)
    const h = dt / n

    this._beginStep()
    this.sampleGround()
    for (let i = 0; i < n; i++) this._substep(h)
    this.syncTrackPose()
  }

  _beginStep(): void {
    const c = this.circuit
    if (!c) {
      this._slope = 0
      this._kerbFade = 0
      return
    }
    const near = c.nearest(this.position, this.trackS)
    this.trackS = near.s
    this.trackLateral = near.lateral
    const sm = c.sampleAt(near.s, _sample)
    const heading = Math.atan2(-sm.tangent.x, -sm.tangent.z)
    this._trackHeading = heading
    this._slope = Math.asin(clamp(sm.tangent.y, -1, 1))
    this._curvature = sm.curvature
    this._halfWidth = c.halfWidth
    // Kerbs fade in with curvature so straights get none; circuit.js lays them on the same corners.
    this._kerbFade = clamp((Math.abs(sm.curvature) - 0.0038) / 0.004, 0, 1)
  }

  _wrapAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2
    while (a < -Math.PI) a += Math.PI * 2
    return a
  }

  private sampleGround(): void {
    this.groundHeight = undefined
    const probe = this.groundProbe
    const c = this.circuit
    if (!probe || !c || Math.abs(this.trackLateral) < c.halfWidth - 2.5) return

    const yaw = this.yaw - (this._trackHeading ?? this.yaw)
    const cos = Math.cos(yaw)
    const sin = Math.sin(yaw)
    const arcScale = Math.max(
      0.5,
      1 - (this._curvature ?? 0) * this.trackLateral,
    )
    for (let i = 0; i < 4; i++) {
      const x = this.cornerX[i]
      const z = this.cornerZ[i] - this.cfg.cgBehind
      probe(
        this.trackS + (z * cos + x * sin) / arcScale,
        this.trackLateral + x * cos - z * sin,
        this.groundWheels[i],
      )
    }

    const [fl, fr, rl, rr] = this.groundWheels
    const front = (fl.height + fr.height) * 0.5
    const rear = (rl.height + rr.height) * 0.5
    const pitch = (front - rear) / this.cfg.wheelbase
    const roll =
      ((fr.height - fl.height) / this.cfg.trackFront +
        (rr.height - rl.height) / this.cfg.trackRear) *
      0.5
    const height = rear + pitch * this.cfg.rearAxle
    this.groundHeight = height
    this.groundPitch = Math.atan(pitch)
    this.groundRoll = Math.atan(roll)

    // The suspension integrates the small deviations from the local ground plane.
    for (let i = 0; i < 4; i++) {
      this.groundWheels[i].height -=
        height +
        pitch * (this.cornerZ[i] - this.cfg.cgBehind) +
        roll * this.cornerX[i]
    }
  }

  _surfaceAt(
    s: number,
    lat: number,
    out: WheelSurface,
    ground?: VehicleGroundSample,
  ): WheelSurface {
    const cfg = this.cfg
    const hw = this._halfWidth ?? 7
    const absLat = Math.abs(lat)
    const sNorm = (((s / (this.circuit?.length ?? 1)) % 1) + 1) % 1
    const band = (lat / (hw * 2) + 0.5) * BUMP_BANDS

    let h = bumpAt(sNorm, band) * 0.011 * cfg.roadRoughness
    h +=
      bumpAt((sNorm * 6.3) % 1, (band * 2.7) % BUMP_BANDS) *
      0.0035 *
      cfg.roadRoughness

    let grip = 1
    let drag = 12
    let kerb = 0
    let kind: VehicleSurface = 'track'

    if (absLat > hw) {
      const t = absLat - hw
      if (
        this._kerbFade > 0 &&
        t < cfg.kerbWidth + 0.35 &&
        !ground?.grass &&
        !ground?.gravel
      ) {
        const rib = Math.sin(s * 12.6) * 0.5 + Math.sin(s * 25.1) * 0.25
        h +=
          (kerbHeight(t) + rib * 0.01 * clamp(t / 0.4, 0, 1)) * this._kerbFade
        grip = cfg.kerbGrip
        drag = 55
        kerb = clamp(t / cfg.kerbWidth, 0, 1)
        kind = 'kerb'
      } else if (ground) {
        grip =
          cfg.runoffGrip * (1 - ground.grass - ground.gravel) +
          cfg.grassGrip * ground.grass +
          cfg.gravelGrip * ground.gravel
        drag = 90 + 330 * ground.grass + 810 * ground.gravel
        h +=
          bumpAt((sNorm * 3.1) % 1, band) *
          (0.01 + 0.018 * ground.grass + 0.025 * ground.gravel)
        kind =
          ground.grass + ground.gravel < 0.5
            ? 'runoff'
            : ground.grass >= ground.gravel
              ? 'grass'
              : 'gravel'
      } else {
        const off = t - (this._kerbFade > 0 ? cfg.kerbWidth : 0)
        h -= clamp(off, 0, 2) * 0.045 // the road drops away
        if (off < 8) {
          kind = 'runoff'
          grip = cfg.runoffGrip
          drag = 90
          h += bumpAt((sNorm * 3.1) % 1, band) * 0.01
        } else if (off < 16) {
          kind = 'gravel'
          grip = cfg.gravelGrip
          drag = 900
          h += bumpAt((sNorm * 17.3) % 1, band) * 0.035
        } else {
          kind = 'grass'
          grip = cfg.grassGrip
          drag = 420
          h += bumpAt((sNorm * 11.7) % 1, band) * 0.028
        }
      }
    }
    out.h = h + (ground?.height ?? 0)
    out.grip = grip
    out.drag = drag
    out.kerb = kerb
    out.kind = kind
    return out
  }

  // ---- the 240 Hz core ----
  _substep(h: number): void {
    const cfg = this.cfg
    const m = cfg.mass

    // ---- where each wheel sits on the road ----
    const dyaw = this._wrapAngle(this.yaw - (this._trackHeading ?? this.yaw))
    const cy = Math.cos(dyaw),
      sy = Math.sin(dyaw)
    let kerbTouch = 0
    let surfaceDrag = 0
    let averageGrip = 0
    for (let i = 0; i < 4; i++) {
      const bx = this.cornerX[i],
        bz = this.cornerZ[i]
      const z = bz - cfg.cgBehind
      const ds = z * cy + bx * sy
      const dl = bx * cy - z * sy
      const s = (this.trackS ?? 0) + ds
      const lat = (this.trackLateral ?? 0) + dl
      const ground =
        this.groundHeight === undefined ? undefined : this.groundWheels[i]
      const info = this._surfaceAt(s, lat, _wheelSurf[i], ground)
      this.surfaceGrip[i] = info.grip
      this.wheelSurface[i] = info.kind
      averageGrip += info.grip * 0.25
      surfaceDrag += info.drag * 0.25
      kerbTouch = Math.max(kerbTouch, info.kerb)
    }
    this.kerbContact = kerbTouch

    this._aero(h)

    this._vertical(h)

    const driveTorque = this._powertrain(h)

    // ---- tyres and wheels ----
    const delta = this.steerAngle()
    let sumFx = 0,
      sumFy = 0,
      sumMz = 0

    const diffTorque = this._differential(driveTorque)
    const brakeTorques = this._brakes(h)

    for (let i = 0; i < 4; i++) {
      const front = i < 2
      const bx = this.cornerX[i],
        bz = this.cornerZ[i]

      let st = 0
      if (front) {
        const inner = Math.sign(bx) === Math.sign(delta) ? 1 : -1
        st =
          delta * (1 + cfg.ackermann * inner * clamp(Math.abs(delta) * 4, 0, 1))
        st += cfg.toeFront * Math.sign(bx)
      } else {
        st += cfg.toeRear * -Math.sign(bx)
      }

      const uw = this.u + this.yawRate * bx
      const vw = this.v - this.yawRate * bz
      const cd = Math.cos(st),
        sd = Math.sin(st)
      const vLong = uw * cd + vw * sd
      const vLat = -uw * sd + vw * cd

      const Fz = this.wheelLoad[i]
      const re = cfg.wheelRadius - Math.min(0.03, Fz / this.tyreRate[i])

      const vRef = Math.max(Math.abs(vLong), 1.0)
      const slipSpeed = vLong - this.wheelOmega[i] * re
      const kx = (h * vRef) / cfg.relaxLong
      this.slipRatio[i] = clamp(
        (this.slipRatio[i] - (h * slipSpeed) / cfg.relaxLong) / (1 + kx),
        -4,
        4,
      )
      const ky = (h * vRef) / cfg.relaxLat
      const tanA = clamp(
        (this.tanAlpha[i] + (h * vLat) / cfg.relaxLat) / (1 + ky),
        -3,
        3,
      )
      this.tanAlpha[i] = tanA
      this.slipAngle[i] = Math.atan(tanA)

      const kappa = this.slipRatio[i]

      let fx = 0,
        fy = 0
      if (Fz > 1) {
        const mu = this._muAt(i, Fz) * this.surfaceGrip[i]

        const nx = kappa / cfg.peakSlipRatio
        const ny = tanA / cfg.peakSlipAngle
        const rho = Math.hypot(nx, ny)
        if (this.player) {
          // Give longitudinal and lateral slip their own force curves before
          // sharing the grip budget. Power application should progressively
          // reduce lateral grip instead of flattening the rear cornering
          // stiffness as soon as driven-wheel slip builds.
          const longForce = Math.sign(nx) * mf(Math.abs(nx), this._mfLong)
          const lateralForce = Math.tanh(tanA / (front ? 0.075 : 0.05))
          const budget =
            (mu * Fz) / Math.max(1, Math.hypot(longForce, lateralForce))
          const sliding = clamp((Math.abs(kappa) - 0.2) / 0.8, 0, 1)
          fx = longForce * budget * cfg.muLongBonus
          fy = -lateralForce * budget * (1 - 0.75 * sliding)
        } else if (rho > 1e-6) {
          const share = mf(rho, this._mfLong)
          const wx = nx / rho,
            wy = ny / rho
          const muDir = mu * (1 + (cfg.muLongBonus - 1) * wx * wx)
          const F = muDir * Fz * share
          fx = wx * F
          fy = -wy * F
        }

        // At parking speeds the relaxed slip can lag behind a wheel that has
        // already spun up or slowed down. Dampen the current tread slip at
        // the contact patch, with only the grip left after cornering.
        const fade = Math.max(0, 1 - Math.abs(vLong) / LOW_SPEED_CONTACT_FADE)
        if (fade > 0 && mu > 0) {
          const lateralUse = fy / (mu * Fz)
          const longGrip = mu * Fz * cfg.muLongBonus
          const available =
            longGrip * Math.sqrt(Math.max(0, 1 - lateralUse ** 2))
          const limit = Math.max(Math.abs(fx), available)
          fx = clamp(
            fx - fade * LOW_SPEED_CONTACT_DAMPING * longGrip * slipSpeed,
            -limit,
            limit,
          )
        }
      }
      this.tyreForceX[i] = fx
      this.tyreForceY[i] = fy

      // ---- wheel rotation ----
      let torque = -fx * re
      if (!front) torque += driveTorque * 0.5 + diffTorque * (i === 2 ? 1 : -1)
      torque -=
        Math.sign(this.wheelOmega[i]) *
        Math.min(6, Math.abs(this.wheelOmega[i]) * 2) // bearing drag
      let omega = this.wheelOmega[i] + (torque / cfg.wheelInertia) * h

      const bt = brakeTorques[i]
      if (bt > 0) {
        const dOmega = (bt / cfg.wheelInertia) * h
        omega =
          Math.abs(omega) <= dOmega ? 0 : omega - Math.sign(omega) * dOmega
      }
      this.wheelOmega[i] = omega
      this.wheelSpin[i] += omega * h
      this.lockup[i] =
        clamp(-kappa * (vLong < 0 ? -1 : 1) - 0.12, 0, 1) * (bt > 50 ? 1 : 0)

      // ---- resolve into the body frame ----
      const bfx = fx * cd - fy * sd
      const bfy = fx * sd + fy * cd
      sumFx += bfx
      sumFy += bfy
      sumMz += bx * bfx - bz * bfy

      const trail =
        0.045 * clamp(1 - Math.abs(tanA) / (cfg.peakSlipAngle * 2.2), 0, 1)
      sumMz += -fy * trail * (front ? 1 : 0.6) * Math.cos(st)

      this._thermal(i, h, fx, fy, vLong, omega * re, vLat, bt)
    }

    // ---- resistances ----
    sumFx -= this._drag
    const resistance = surfaceDrag / Math.max(3, this.speed)
    sumFx -= resistance * this.u
    sumFy -= resistance * this.v
    if (this.groundHeight !== undefined) {
      sumFx -= m * G * Math.sin(this.groundPitch)
      sumFy -= m * G * Math.sin(this.groundRoll)
    } else {
      sumFx -= m * G * Math.sin(this._slope ?? 0)
    }

    // ---- electronic stability control ----
    const stability = this._stability(delta)
    if (!this.airborne) sumMz += stability * averageGrip

    // ---- rigid-body update ----
    const ax = sumFx / m // body-frame accel
    const ay = sumFy / m
    this.u += (ax - this.v * this.yawRate) * h
    this.v += (ay + this.u * this.yawRate) * h

    const yawAero = -(this._yawDamp ?? 0) * this.yawRate
    this.yawRate += ((sumMz + yawAero) / cfg.inertiaYaw) * h
    this.yaw += this.yawRate * h

    if (Math.abs(this.u) < 0.04 && this.controls.throttle < 0.02) {
      this.u = 0
      this.v *= 0.5
    }

    // Smooth the real body-frame accelerations for the HUD and camera rather than differentiating u and v.
    const blend = 1 - Math.exp(-h * 22)
    this.gLong = lerp(this.gLong, ax / G, blend)
    this.gLat = lerp(this.gLat, ay / G, blend)
    this.gVert = lerp(
      this.gVert,
      (this.wheelLoad[0] +
        this.wheelLoad[1] +
        this.wheelLoad[2] +
        this.wheelLoad[3]) /
        (m * G),
      blend,
    )

    // ---- move ----
    _F.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    _R.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
    this._cg.addScaledVector(_F, this.u * h).addScaledVector(_R, this.v * h)
    this.position.copy(this._cg).addScaledVector(_F, cfg.cgBehind)

    if (this.circuit) {
      const dyaw2 = this._wrapAngle(this.yaw - (this._trackHeading ?? this.yaw))
      this.trackS += (this.u * Math.cos(dyaw2) + this.v * Math.sin(dyaw2)) * h
      this.trackLateral +=
        (-this.u * Math.sin(dyaw2) + this.v * Math.cos(dyaw2)) * h
    }
  }

  // ---- aerodynamics ----
  _aero(h: number): void {
    const cfg = this.cfg
    const drsOpen =
      this.drsActive && this.speed > 13 && this.controls.brake < 0.05
    this.drsBlend = lerp(this.drsBlend, drsOpen ? 1 : 0, 1 - Math.exp(-h * 11))

    const vAir = this.u
    const q = 0.5 * cfg.rho * vAir * Math.abs(vAir)

    const gf = this._groundEffect(this._rideFront, this._rideRear)
    const dirty = this.wake.dirty

    let clA =
      cfg.clA *
      gf *
      (1 - cfg.drsDownforceDrop * this.drsBlend) *
      (1 - cfg.dirtyAirDownforce * dirty)
    let cdA =
      cfg.cdA *
      (1 - cfg.drsDragDrop * this.drsBlend) *
      (1 - cfg.slipstreamDrag * this.wake.tow)
    cdA *= 1 + 0.16 * (gf - 1)

    const downforce = Math.max(0, q * clA)
    this._downforce = downforce
    this._drag = q * cdA
    this._yawDamp = cfg.yawDamping * Math.abs(vAir) * 0.01

    const rake = this._rideRear - this._rideFront
    let balance =
      cfg.aeroBalance +
      cfg.rakeBalanceGain *
        (rake - (cfg.rideHeightRear - cfg.rideHeightFront)) +
      cfg.drsBalanceShift * this.drsBlend -
      cfg.dirtyAirBalance * dirty
    if (this._rideFront < cfg.floorStallHeight * 1.6) {
      balance -=
        0.06 *
        clamp(
          (cfg.floorStallHeight * 1.6 - this._rideFront) / cfg.floorStallHeight,
          0,
          1,
        )
    }
    balance = clamp(balance, 0.34, 0.56)
    this._aeroBalance = balance
    this._aeroFront = downforce * balance
    this._aeroRear = downforce * (1 - balance)
  }

  _groundEffect(rhF: number, rhR: number): number {
    const cfg = this.cfg
    const nominal = (cfg.rideHeightFront + cfg.rideHeightRear) * 0.5
    const h = Math.max(0.001, (rhF + rhR) * 0.5)
    const gain =
      1 +
      cfg.groundEffectGain *
        (cfg.groundEffectScale / (h + cfg.groundEffectScale) -
          cfg.groundEffectScale / (nominal + cfg.groundEffectScale))
    const stall =
      h < cfg.floorStallHeight ? clamp(h / cfg.floorStallHeight, 0.35, 1) : 1
    return clamp(gain * stall, 0.55, 1.55)
  }

  // ---- vertical model ----
  _vertical(h: number): void {
    const cfg = this.cfg
    const ms = this.sprungMass
    const mu = cfg.unsprungPerCorner

    const ax = this.gLong * G
    const ay = this.gLat * G

    const rcAvg = (cfg.rollCentreFront + cfg.rollCentreRear) * 0.5
    const rollMoment = -ms * ay * (cfg.cgHeight - rcAvg)
    const antiLong = ax > 0 ? cfg.antiSquat : cfg.antiDive
    const pitchMoment =
      ms * ax * cfg.cgHeight * (1 - antiLong) -
      this._aeroFront * this.af +
      this._aeroRear * this.ar

    const geoLatF =
      (cfg.mass * this.frontMassFraction * ay * cfg.rollCentreFront) /
      cfg.trackFront
    const geoLatR =
      (cfg.mass * (1 - this.frontMassFraction) * ay * cfg.rollCentreRear) /
      cfg.trackRear
    const geoLong = (cfg.mass * ax * cfg.cgHeight * antiLong) / cfg.wheelbase

    const d = _defl,
      dv = _deflVel
    for (let i = 0; i < 4; i++) {
      const zs =
        this.heave +
        this.pitchBody * this.cornerZ[i] -
        this.rollBody * this.cornerX[i]
      const zsv =
        this.heaveVel +
        this.pitchVel * this.cornerZ[i] -
        this.rollVel * this.cornerX[i]
      d[i] = zs - this.wheelZ[i]
      dv[i] = zsv - this.wheelZVel[i]
    }
    const arbF = cfg.arbFront * (d[0] - d[1]) * 0.5
    const arbR = cfg.arbRear * (d[2] - d[3]) * 0.5

    let sumF = 0,
      sumPitch = 0,
      sumRoll = 0
    const susp = _susp

    for (let i = 0; i < 4; i++) {
      const front = i < 2
      let f = this.staticSpring[i] - this.springRate[i] * d[i]
      const compression = -d[i]
      if (compression > cfg.bumpStopGap)
        f += cfg.bumpStopRate * (compression - cfg.bumpStopGap)
      if (d[i] > cfg.droopLimit)
        f -= cfg.bumpStopRate * 0.4 * (d[i] - cfg.droopLimit)

      f += (front ? arbF : arbR) * Math.sign(this.cornerX[i])

      // a high-rate damper can never destabilise the 240 Hz step.
      const c =
        dv[i] < 0
          ? front
            ? cfg.bumpFront
            : cfg.bumpRear
          : front
            ? cfg.reboundFront
            : cfg.reboundRear
      const mred = 1 / (4 / ms + 1 / mu)
      const fd = (-c * dv[i]) / (1 + (c * h) / mred)
      f += fd

      susp[i] = f
      sumF += f
      sumPitch += f * this.cornerZ[i]
      sumRoll += -f * this.cornerX[i]
    }

    const heaveAcc = (sumF - ms * G - this._downforce) / ms
    this.heaveVel += heaveAcc * h
    this.heave += this.heaveVel * h

    this.pitchVel += ((sumPitch + pitchMoment) / cfg.inertiaPitch) * h
    this.pitchBody += this.pitchVel * h

    this.rollVel += ((sumRoll + rollMoment) / cfg.inertiaRoll) * h
    this.rollBody += this.rollVel * h

    let contact = 0
    for (let i = 0; i < 4; i++) {
      const road = _wheelSurf[i].h
      const defl = this.tyreStatic[i] + road - this.wheelZ[i]
      let Fz = 0
      if (defl > 0) {
        const kt =
          this.tyreRate[i] *
          (0.85 + (0.15 * this.tyrePressure[i]) / cfg.tyrePressureOpt)
        Fz = kt * defl
        const ct = cfg.tyreDamping
        Fz += (-ct * this.wheelZVel[i]) / (1 + (ct * h) / mu)
        if (Fz < 0) Fz = 0
      }

      const geoLat = i < 2 ? geoLatF : geoLatR
      let extra = -Math.sign(this.cornerX[i]) * geoLat
      extra += (i < 2 ? -1 : 1) * geoLong * 0.5
      const total = Math.max(0, Fz + extra)
      this.wheelLoad[i] = total
      if (total > 30) contact++

      const acc = (Fz - susp[i] - mu * G) / mu
      this.wheelZVel[i] += acc * h
      this.wheelZ[i] += this.wheelZVel[i] * h
      this.wheelZ[i] = clamp(this.wheelZ[i], -0.12, 0.14)

      this.suspension[i] = clamp(-d[i], -cfg.droopLimit, 0.06)
    }
    this.airborne = contact === 0

    if (!Number.isFinite(this.heave)) {
      this.heave = 0
      this.heaveVel = 0
    }
    this.heave = clamp(this.heave, -0.1, 0.3)
    this.pitchBody = clamp(this.pitchBody, -0.09, 0.09)
    this.rollBody = clamp(this.rollBody, -0.09, 0.09)

    this._rideFront = Math.max(
      0.001,
      cfg.rideHeightFront + this.heave + this.pitchBody * this.af,
    )
    this._rideRear = Math.max(
      0.001,
      cfg.rideHeightRear + this.heave - this.pitchBody * this.ar,
    )
  }

  // ---- powertrain ----
  _driveRatio(gear = this.gear): number {
    const { gearRatios, finalDrive } = this.cfg
    return (gear < 0 ? -gearRatios[0] : gearRatios[gear - 1]) * finalDrive
  }

  _gearedRpm(gear: number = this.gear): number {
    const ratio = this._driveRatio(gear)
    const rearOmega = (this.wheelOmega[2] + this.wheelOmega[3]) * 0.5
    return gearRpm(rearOmega, ratio)
  }

  _roadRpm(gear: number = this.gear): number {
    // Tyres actually roll on ~0.345 m rather than the 0.36 m unloaded radius, a 4.5% disagreement the gearing ignores.
    const sr = Math.max(0, this.slipRatio[2], this.slipRatio[3])
    return this._gearedRpm(gear) / (1 + sr)
  }

  _gearForSpeed(speed: number): number {
    const cfg = this.cfg
    const wheelOmega = speed / cfg.wheelRadius
    for (let g = 1; g <= cfg.gearRatios.length; g++) {
      if (gearRpm(wheelOmega, this._driveRatio(g)) < cfg.shiftRpm) return g
    }
    return cfg.gearRatios.length
  }

  _powertrain(h: number): number {
    const cfg = this.cfg
    const ratio = this._driveRatio()
    const reversing = ratio < 0
    const throttle =
      clamp(this.controls.throttle, 0, 1) *
      (reversing ? clamp((8 - this.speed) / 2, 0, 1) : 1)

    // Clutch locks once geared rpm clears idle (~35 km/h); below that it is throttle-fed through a speed ramp (full by 9 m/s) so launch torque cannot smoke the rears.
    const geared = this._gearedRpm()
    const lock = clamp(
      (geared - cfg.idleRpm * 0.55) / (cfg.idleRpm * 0.5),
      0,
      1,
    )
    const rolling = clamp(this.speed / 9, 0, 1)
    const clutch = Math.max(lock, throttle * (0.22 + 0.42 * rolling))
    const target = Math.max(cfg.idleRpm * (throttle > 0.2 ? 1 : 0.86), geared)
    this.rpm = lerp(
      this.rpm,
      target,
      1 - Math.exp(-h * (clutch > 0.99 ? 40 : 9)),
    )
    this.rpm = clamp(this.rpm, 500, cfg.redline * 1.03)

    this._shiftTimer = Math.max(0, this._shiftTimer - h)
    this._shiftLock = Math.max(0, this._shiftLock - h)
    if (!reversing && this._shiftLock === 0) {
      const roadRpm = this._roadRpm()
      if (roadRpm > cfg.shiftRpm && this.gear < cfg.gearRatios.length) {
        this._engageGear(this.gear + 1)
      } else if (this.gear > 1) {
        const lower =
          cfg.gearRatios[this.gear - 2] / cfg.gearRatios[this.gear - 1]
        if (
          roadRpm * lower < cfg.shiftRpm * 0.94 &&
          roadRpm < cfg.shiftRpm * 0.7
        )
          this._engageGear(this.gear - 1)
      }
    }

    const spool = throttle > 0.15 && this.rpm > 6000
    const tau = this._ersDeploying ? cfg.turboAntiLag : cfg.turboLag
    this.boost = lerp(
      this.boost,
      spool ? clamp(this.rpm / 9000, 0, 1) : 0.05,
      1 - Math.exp(-h / (spool ? tau : 0.22)),
    )

    const omegaE = Math.max(60, (this.rpm * 2 * Math.PI) / 60)
    const flowW =
      (fuelFlowKgPerHour(this.rpm) / 3600) *
      cfg.fuelLhv *
      cfg.thermalEfficiency *
      (this.rpm > 12000 ? lerp(1, 0.92, (this.rpm - 12000) / 3000) : 1)
    const fuelLimited = flowW / omegaE
    const mech = mechanicalTorque(this.rpm) * (cfg.maxTorque / 605)
    let ice = Math.min(mech, fuelLimited) * throttle * lerp(0.55, 1, this.boost)

    if (this.rpm > cfg.redline) ice = 0
    if (this._shiftTimer > 0) ice = 0
    ice -=
      (1 - throttle) * cfg.engineBrake * clamp(this.rpm / cfg.redline, 0, 1)
    ice -= cfg.engineFrictionBase + cfg.engineFrictionRpm * this.rpm

    // ---- ERS ----
    const wantDeploy =
      !reversing &&
      (this.controls.ers || throttle > 0.85) &&
      this.ers > 0 &&
      this.ersLapDeployed < cfg.ersDeployPerLapJ &&
      this.rpm > 5500
    this._ersDeploying = wantDeploy
    let mguk = 0
    if (wantDeploy) {
      mguk = cfg.ersPowerW * clamp(throttle * 1.1, 0, 1)
      const used = Math.min(
        mguk * h,
        this.ers,
        cfg.ersDeployPerLapJ - this.ersLapDeployed,
      )
      mguk = used / h
      this.ers -= used
      this.ersLapDeployed += used
      ice += mguk / omegaE
    }
    this._mgukPower = mguk

    if (throttle > 0.35 && this.rpm > 8000) {
      const e = cfg.mguHHarvestW * throttle * h
      this.ers = Math.min(cfg.ersCapacityJ, this.ers + e)
    }

    if (this.circuit) {
      const s = this.trackS
      if (this._lastS - s > this.circuit.length * 0.5) {
        this.ersLapDeployed = 0
        this.ersLapHarvested = 0
      }
      this._lastS = s
    }

    // ---- traction control ----
    const tc = this.cfg.assists.traction
    if (tc > 0) {
      const direction = Math.sign(ratio)
      const slip = Math.max(
        this.slipRatio[2] * direction,
        this.slipRatio[3] * direction,
      )
      const target = cfg.peakSlipRatio * lerp(1.55, 1.08, tc)
      const over = clamp((slip - target) / (cfg.peakSlipRatio * 0.9), 0, 1)
      this._tcCut = lerp(this._tcCut, over, 1 - Math.exp(-h * lerp(22, 60, tc)))
    } else this._tcCut = 0

    const crank = ice * (1 - this._tcCut * 0.97)
    const wheelTorque = crank * ratio * cfg.driveEfficiency * clutch
    if (!this.player || crank <= 0) return wheelTorque

    // Limit the short gears' torque multiplication. This pedal map uses
    // road speed, pedal position and surface type, so it cannot correct wheelspin.
    const speedFactor = clamp(Math.abs(this.u) / 65, 0, 1) ** 2
    const rearLooseSurface = Math.max(
      this._looseSurface(2),
      this._looseSurface(3),
    )
    const torqueLimit =
      lerp(1300, 4000, speedFactor) * throttle * lerp(1, 0.4, rearLooseSurface)
    return clamp(wheelTorque, -torqueLimit, torqueLimit)
  }

  private _looseSurface(i: number): number {
    if (this.groundHeight !== undefined) {
      const { grass, gravel } = this.groundWheels[i]
      return grass + gravel
    }
    const surface = this.wheelSurface[i]
    return Number(surface === 'grass' || surface === 'gravel')
  }

  private _engageGear(next: number): void {
    this.gear = next
    this._shiftTimer = this.cfg.shiftTime
    this._shiftLock = this.cfg.shiftTime + 0.06
  }

  /** Clutch-pack LSD: preload plus a torque-sensitive ramp, different on power and overrun. Returns torque added to the LEFT rear and removed from the right, so it only moves torque across the axle. */
  _differential(driveTorque: number): number {
    const cfg = this.cfg
    const dOmega = this.wheelOmega[2] - this.wheelOmega[3]
    const ramp =
      driveTorque * this.gear >= 0 ? cfg.diffPowerRamp : cfg.diffCoastRamp
    const capacity = cfg.diffPreload + Math.abs(driveTorque) * ramp
    return clamp(-dOmega * cfg.diffViscous, -capacity, capacity)
  }

  _brakes(h: number): number[] {
    const cfg = this.cfg
    const pedal = clamp(this.controls.brake, 0, 1)
    const out = _brakeT
    const abs = cfg.assists.abs
    // Calibrate pedal torque for the available dry grip at road speed.
    // The pedal map is open loop; individual wheels can still lock.
    const speedFactor = clamp(Math.abs(this.u) / 75, 0, 1) ** 2
    const frontTorque = this.player
      ? lerp(2300, 5100, speedFactor)
      : cfg.brakeTorqueFront
    const rearTorque = this.player
      ? lerp(1000, 3000, speedFactor)
      : cfg.brakeTorqueRear
    const biasF = cfg.brakeBias / 0.585
    const biasR = (1 - cfg.brakeBias) / 0.415

    for (let i = 0; i < 4; i++) {
      const front = i < 2
      const axle = front ? frontTorque * biasF : rearTorque * biasR
      let t = pedal * axle * 0.5
      t *= brakeFriction(this.brakeTemp[i], cfg)

      if (abs > 0 && t > 0) {
        const over = clamp(
          (-this.slipRatio[i] * (this.u < 0 ? -1 : 1) -
            cfg.peakSlipRatio * 1.1) /
            0.1,
          0,
          1,
        )
        this._absRelease[i] = lerp(
          this._absRelease[i],
          over * abs,
          1 - Math.exp(-h * 60),
        )
        t *= 1 - this._absRelease[i] * 0.9
      } else {
        this._absRelease[i] = 0
      }
      out[i] = t
    }
    if (
      pedal > 0.08 &&
      this.ers < cfg.ersCapacityJ &&
      this.ersLapHarvested < cfg.ersHarvestKPerLapJ &&
      this.speed > 12
    ) {
      const rearOmega = Math.max(
        4,
        (Math.abs(this.wheelOmega[2]) + Math.abs(this.wheelOmega[3])) * 0.5,
      )
      const harvestW = cfg.ersHarvestPowerW * Math.min(1, pedal * 1.6)
      const torque = Math.min(2600, harvestW / rearOmega) // reaction at the wheels
      // On the player's car, regeneration replaces part of the rear friction
      // braking so battery charge does not change the total pedal torque.
      if (!this.player) {
        out[2] += torque * 0.5
        out[3] += torque * 0.5
      }
      const e =
        (this.player
          ? Math.min(torque, out[2] + out[3]) * rearOmega
          : harvestW) * h
      this.ers = Math.min(cfg.ersCapacityJ, this.ers + e)
      this.ersLapHarvested += e
    }
    return out
  }

  // ---- tyre condition ----
  _muAt(i: number, Fz: number): number {
    const cfg = this.cfg
    const ratio = clamp(Fz / this.loadRef[i], 0.25, 4)
    let mu = this.muNominal[i] * Math.pow(ratio, -cfg.loadExponent) * cfg.muBase

    const dT = (this.tyreTemp[i] - cfg.tyreOptTemp) / cfg.tyreTempWindow
    mu *= lerp(cfg.tyreColdGrip, 1, clamp(1 - dT * dT, 0, 1))

    const dp = (this.tyrePressure[i] - cfg.tyrePressureOpt) / 0.45
    mu *= clamp(1 - 0.16 * dp * dp, 0.7, 1)

    mu *= 1 - cfg.camberGain * Math.abs(this.rollBody) * 0.5

    return mu
  }

  _thermal(
    i: number,
    h: number,
    fx: number,
    fy: number,
    vLong: number,
    wheelSurfaceSpeed: number,
    vLat: number,
    brakeTorque: number,
  ): void {
    const cfg = this.cfg
    const slidePower =
      Math.abs(fx * (wheelSurfaceSpeed - vLong)) + Math.abs(fy * vLat)
    const flexPower = this.wheelLoad[i] * Math.abs(vLong) * 0.0016

    const air = 26 + this.speed * 0.25
    const surf = this.tyreTemp[i],
      core = this.tyreCore[i],
      carc = this.tyreCarcass[i]

    this.tyreTemp[i] =
      surf +
      h *
        (slidePower * 0.0022 -
          (surf - air) * (0.35 + this.speed * 0.01) -
          (surf - core) * 1.6)
    this.tyreCore[i] =
      core +
      h *
        ((surf - core) * 0.55 +
          flexPower * 0.01 +
          Math.max(0, this.brakeTemp[i] - core) * 0.01 -
          (core - carc) * 0.3)
    this.tyreCarcass[i] =
      carc + h * ((core - carc) * 0.16 - (carc - air) * 0.03)

    this.tyreTemp[i] = clamp(this.tyreTemp[i], 20, 175)
    this.tyreCore[i] = clamp(this.tyreCore[i], 20, 165)
    this.tyreCarcass[i] = clamp(this.tyreCarcass[i], 20, 150)

    this.tyrePressure[i] =
      (cfg.tyrePressureCold * (this.tyreCarcass[i] + 273)) / (25 + 273)

    const brakePower = Math.abs(brakeTorque * this.wheelOmega[i])
    const cool = (this.brakeTemp[i] - air) * (0.16 + this.speed * 0.0075)
    this.brakeTemp[i] = clamp(
      this.brakeTemp[i] + h * (brakePower * 0.0032 - cool),
      60,
      1250,
    )
  }

  // ---- assists ----
  _stability(delta: number): number {
    if (this.speed < 8) {
      this.understeer = 0
      return 0
    }
    const cfg = this.cfg

    const Kus = 0.0016
    const ref = -(this.u * delta) / (cfg.wheelbase + Kus * this.u * this.u)
    const muCap = (1.9 * G) / Math.max(this.u, 8)
    const target = clamp(ref, -muCap, muCap)
    const err = target - this.yawRate

    this.understeer = clamp(
      (Math.abs(target) - Math.abs(this.yawRate)) /
        Math.max(0.15, Math.abs(target)),
      -1,
      1,
    )

    const k = cfg.assists.stability
    if (k <= 0) return 0
    const dead = 0.035
    const e = Math.sign(err) * Math.max(0, Math.abs(err) - dead)
    return clamp(e * k * 12000 * clamp(this.speed / 26, 0, 1), -3200, 3200)
  }

  // ---- pose and telemetry ----
  /** Collision corrections must move the integration origin with the body. */
  displace(dx: number, dz: number): void {
    this.position.x += dx
    this.position.z += dz
    this._cg.x += dx
    this._cg.z += dz
  }

  syncContact(): void {
    this._beginStep()
    this.syncTrackPose()
  }

  _updateCg(): void {
    _F.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    this._cg.copy(this.position).addScaledVector(_F, -this.cfg.cgBehind)
  }

  syncTrackPose(): void {
    const sm = this.circuit ? this.circuit.sampleAt(this.trackS, _sample) : null
    if (sm) {
      this._trackHeading = Math.atan2(-sm.tangent.x, -sm.tangent.z)
      this._curvature = sm.curvature
    }
    this.sampleGround()
    this._syncPose(sm)
    this._updateTelemetry()
  }

  private _syncPose(sm: VehicleCircuitSample | null): void {
    const circuit = this.circuit
    if (this.groundHeight !== undefined) {
      this.position.y = this.groundHeight + this.heave
    } else if (circuit) {
      circuit.pointAt(this.trackS, this.trackLateral, 0, _surf)
      this.position.y = _surf.y + this.heave
    }

    let roadPitch = this.groundPitch
    let roadRoll = this.groundRoll
    if (this.groundHeight === undefined) {
      roadPitch = 0
      roadRoll = 0
      if (sm && circuit) {
        const slope = sm.tangent.y / Math.hypot(sm.tangent.x, sm.tangent.z)
        const camber =
          sm.banking * 0.5 -
          (clamp(this.trackLateral / 3, -1, 1) * 0.1) / circuit.halfWidth
        const heading = Math.atan2(-sm.tangent.x, -sm.tangent.z)
        const angle = this.yaw - heading
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        roadPitch = Math.atan(slope * cos - camber * sin)
        roadRoll = Math.atan(slope * sin + camber * cos)
      }
    }

    // Match the slope at the current position. Render interpolation already
    // smooths the pose between steps, and the suspension supplies body motion.
    this.pitch = roadPitch + this.pitchBody
    this.roll = roadRoll - this.rollBody

    _euler.set(this.pitch, this.yaw, this.roll, 'YXZ')
    this.quaternion.setFromEuler(_euler)
  }

  _updateTelemetry(): void {
    const t = this.telemetry
    const cfg = this.cfg
    t.speed = this.speed
    t.speedKph = this.speedKph
    t.rpm = this.rpm
    t.rpmNorm = clamp(this.rpm / cfg.redline, 0, 1.05)
    t.gear = this.gear
    t.throttle = this.controls.throttle
    t.brake = this.controls.brake
    t.steer = this.controls.steer
    t.drs = this.drsActive && this.drsBlend > 0.5
    t.drsBlend = this.drsBlend
    t.drsAvailable = this.drsAvailable
    t.ers = this.ers / cfg.ersCapacityJ
    t.ersDeployedLap = this.ersLapDeployed / cfg.ersDeployPerLapJ
    t.ersPower = this._mgukPower ?? 0
    t.boost = this.boost
    t.gLat = this.gLat
    t.gLong = this.gLong
    t.gVert = this.gVert
    t.wheelSpin = this.wheelSpin
    t.wheelOmega = this.wheelOmega
    t.suspension = this.suspension
    t.slipRatio = this.slipRatio
    t.slipAngle = this.slipAngle
    t.tyreTemp = this.tyreTemp
    t.tyreCarcass = this.tyreCarcass
    t.tyrePressure = this.tyrePressure
    t.wheelLoad = this.wheelLoad
    t.brakeTemp = this.brakeTemp
    t.lockup = this.lockup
    t.onTrack = this.onTrack =
      Math.abs(this.trackLateral) <= (this.circuit?.halfWidth ?? 7) + 0.6
    t.airborne = this.airborne
    t.kerb = this.kerbContact
    t.trackS = this.trackS
    t.trackLateral = this.trackLateral
    t.rideHeightFront = this._rideFront
    t.rideHeightRear = this._rideRear
    t.rake = this._rideRear - this._rideFront
    t.downforce = this._downforce
    t.drag = this._drag
    t.aeroBalance = this._aeroBalance ?? cfg.aeroBalance
    t.dirtyAir = this.wake.dirty
    t.slipstream = this.wake.tow
    t.understeer = this.understeer
    t.tcCut = this._tcCut
    t.absActive = Math.max(
      this._absRelease[0],
      this._absRelease[1],
      this._absRelease[2],
      this._absRelease[3],
    )
    t.brakeBias = cfg.brakeBias
  }

  /** Peak lateral acceleration the car can sustain at `speed`, m/s^2, using the same aero map and load-sensitive tyre as the physics. */
  corneringLimit(speed: number): number {
    const cfg = this.cfg
    // The AI's only model of cornering grip (three call sites, all in `ai/opponents.js`), so it deliberately discounts peak aero and grip via the effective profiles.
    const down =
      0.5 * cfg.rho * cfg.clA * speed * speed * cfg.aeroEffectiveProfile
    const total = cfg.mass * G + down
    const front = total * this.frontMassFraction * 0.5
    const rear = total * (1 - this.frontMassFraction) * 0.5
    const muF =
      cfg.muFront *
      Math.pow(clamp(front / cfg.loadRefFront, 0.25, 4), -cfg.loadExponent)
    const muR =
      cfg.muRear *
      Math.pow(clamp(rear / cfg.loadRefRear, 0.25, 4), -cfg.loadExponent)
    const mu =
      (muF * this.frontMassFraction + muR * (1 - this.frontMassFraction)) *
      cfg.muBase
    return (mu * total * 0.97 * cfg.gripEffectiveProfile) / cfg.mass
  }
}

export function applyWakes(
  cars: ReadonlyArray<{ vehicle: Vehicle }>,
  circuit: Pick<VehicleCircuit, 'wrapS'>,
): void {
  for (const { vehicle: v } of cars) {
    let gap = Infinity
    let align = 0
    for (const { vehicle: o } of cars) {
      if (o === v) continue
      const ds = circuit.wrapS(o.trackS - v.trackS)
      if (ds <= 0.5 || ds > 70) continue
      const dLat = Math.abs(o.trackLateral - v.trackLateral)
      if (dLat > 5.5) continue
      if (ds < gap) {
        gap = ds
        align = clamp(1 - dLat / 5.5, 0, 1)
      }
    }
    if (gap === Infinity) {
      v.wake.dirty = 0
      v.wake.tow = 0
      continue
    }
    const near = clamp(1 - (gap - 3) / 55, 0, 1)
    v.wake.dirty = Math.pow(near, 1.35) * align
    v.wake.tow = clamp(1 - (gap - 3) / 30, 0, 1) * align
  }
}
