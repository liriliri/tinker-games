import type { VehicleGroundSample } from 'tinker-share/scenes/track/world/ground'
export type { VehicleGroundSample } from 'tinker-share/scenes/track/world/ground'
import type * as THREE from 'three'

export interface PacejkaConfig {
  B: number
  C: number
  E: number
}

export interface AssistsConfig {
  traction: number
  abs: number
  stability: number
}

export interface VehicleConfig {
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

export type VehicleConfigInput = Partial<Omit<VehicleConfig, 'assists'>> & {
  assists?: Partial<AssistsConfig>
}

export interface VehicleControls {
  steer: number
  throttle: number
  brake: number
  drs: boolean
  ers: boolean
}

export interface VehicleWake {
  dirty: number
  tow: number
}

export interface VehicleCircuitSample {
  tangent: THREE.Vector3
  banking: number
  curvature: number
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

export interface VehicleOptions {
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

export interface VehicleTelemetry {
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

export interface TrackSample extends VehicleCircuitSample {
  position: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
  s: number
  racing: number
}

export interface WheelSurface {
  h: number
  grip: number
  drag: number
  kerb: number
  kind: VehicleSurface
}
