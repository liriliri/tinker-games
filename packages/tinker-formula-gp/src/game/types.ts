import type { QualityTier } from '../view/quality'
/** Race session data types: cars, timing, strategy and control state. */
import * as THREE from 'three'
import { type TyreCompound } from 'tinker-share/models/vehicles/formula1'
import type { VehicleResetOptions } from '../car/vehicle'

export interface TyreSpec {
  labelKey: string
  letter: string
  pace: number
  wear: number
  life: number
  colour: string
}

export interface DifficultyDef {
  labelKey: string
  ai: number
  assists: { tc: number; abs: number; stability: number }
  fuel: number
  wear: number
}

export interface SessionDef {
  key: string
  labelKey: string
  short: string
  timed: boolean
  minutes: number
  drop: number
  flyingStart: boolean
  solo?: boolean
}

export interface WeekendFormat {
  labelKey: string
  sessions: string[]
}

export interface RaceCircuitDrsZone {
  detectS: number
  startS?: number
  endS?: number
}

interface RaceCircuitSample {
  tangent: { x: number; z: number }
}

export interface RaceCircuit {
  length: number
  halfWidth: number
  step: number
  sectorStarts: readonly number[]
  drsZones: readonly RaceCircuitDrsZone[]
  corners?: readonly unknown[]
  sectorOf(s: number): number
  nearest(p: THREE.Vector3): { s: number }
  wrapS(s: number): number
  sampleIndex(s: number): number
  gridSlot(index: number): { s: number; lateral: number }
  racingLineOffset(s: number): number
  drsZoneAt(s: number): RaceCircuitDrsZone | null
  sampleAt(s: number): RaceCircuitSample
  pointAt(
    s: number,
    lateral?: number,
    lift?: number,
    out?: THREE.Vector3,
  ): THREE.Vector3
}

interface VehicleConfigLike {
  mass: number
  tyreWearRate: number
  _baseMass?: number | null
  _baseWear?: number | null
  wheelRadius?: number
  redline?: number
  [key: string]: unknown
}

interface VehicleControlsLike {
  throttle: number
  brake: number
  steer: number
  drs?: boolean | number
}

interface VehicleTelemetryLike {
  drs?: boolean | number
  fuelLoad?: number
  fuelKg?: number
  fuelLaps?: number
  fuelLapsMargin?: number
  compound?: TyreCompound
  tyreAge?: number
  tyreLife?: number
}

interface VehicleAssistOverrides {
  traction: number
  abs: number
  stability: number
}

export interface RaceVehicle {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  yaw: number
  u: number
  v: number
  yawRate: number
  trackS: number
  trackLateral: number
  readonly speed: number
  cfg: VehicleConfigLike
  controls: VehicleControlsLike
  wheelOmega: number[]
  wheelSpin: number[]
  slipRatio: number[]
  slipAngle: number[]
  rpm: number
  gear: number
  heave: number
  heaveVel: number
  pitchBody: number
  pitchVel: number
  rollBody: number
  rollVel: number
  pitch: number
  roll: number
  gLat: number
  gLong: number
  wheelZ: number[]
  wheelZVel: number[]
  suspension: number[]
  lockup: number[]
  tyreWear: number[]
  telemetry?: VehicleTelemetryLike | null
  drsActive?: boolean
  drsAvailable?: boolean
  reset(opts?: VehicleResetOptions): unknown
  setAssists?(assists: VehicleAssistOverrides): void
  _updateTelemetry?(): void
  _deriveGeometry?(): void
}

interface AiPersona {
  skill: number
  paceScale: number
  brakeConfidence: number
  _baseSkill?: number
  _racePace?: number | null
}

export interface RaceCarAi {
  persona?: AiPersona
  compound?: TyreCompound | null
  tyreLife?: number
  lateralBias?: number
  launched?: boolean
  launchTimer?: number
  mode?: string
  blueFlag?: boolean
  pitRequested?: boolean
  fitTyres?(compound: string): void
}

interface WheelView {
  spinGroup?: THREE.Object3D | null
}

interface WheelsView {
  setCompound?(compound: string): void
  wheels?: WheelView[]
}

interface CarModelView {
  wheels?: WheelsView | null
}

interface CarEntryView {
  driver: { code: string; name: string; number: number }
  team: { name: string; short: string; primary: string }
}

export interface RaceCar {
  position?: number
  index: number
  entry: CarEntryView
  vehicle: RaceVehicle
  ai?: RaceCarAi | null
  model?: CarModelView | null
  compound?: TyreCompound | null
  inPit?: boolean
  distance?: number
  lastS?: number
  lap?: number
  _wheelOff?: number
}

export interface OpponentField {
  setActive(indices: number[]): void
  cars: RaceCar[]
  profile?: ArrayLike<number> | null
  drsEnabled?: boolean
  syncModels?(): void
}

interface MarshalCell {
  setX(index: number, x: number): unknown
  needsUpdate: boolean
}

interface MarshalMesh {
  count: number
  getMatrixAt(index: number, matrix: THREE.Matrix4): void
}

export interface RaceEnvironment {
  group?: THREE.Object3D | null
  setStartLights?(n: number): void
}

export interface WeatherLike {
  wetness?: number
  labelKey?: string
  conditions?: { labelKey?: string } | null
  setState?(
    name: string,
    opts?: { immediate?: boolean; transition?: number },
  ): void
}

interface HudLike {
  setVisible?(visible: boolean): void
  setGlass?(on: boolean): void
}

interface AudioLike {
  setMasterVolume?(volume: number): void
  resume?(): unknown
}

interface RigLike {
  mode: string
  orbitAngle: number
  orbitAngleTrim: number
  orbitRadius: number
  orbitHeight: number
  orbitDolly: number
  orbitLead: number
  orbitFov: number
  orbitSpeed: number
  setMode(mode: string, opts?: unknown): unknown
  snap(): void
  update(dt: number): void
}

export interface InstancedMarshalMesh extends THREE.Object3D {
  isInstancedMesh?: boolean
  geometry?: { getAttribute(name: string): MarshalCell | null }
  count: number
  getMatrixAt(index: number, matrix: THREE.Matrix4): void
}

export interface RaceEngine {
  configureGrid(driver: number, livery: number): void
  setQuality(name: QualityTier): void
  input: { reset(): void }
  field: OpponentField
  environment: RaceEnvironment | null
  weather: WeatherLike | null
  circuit: RaceCircuit
  captureShot?: string | null
  _autoDriver?: { launched?: boolean; launchTimer?: number } | null
  frozen?: boolean
  rig: RigLike
  hud?: HudLike | null
  audio?: AudioLike | null
  player?: RaceCar | null
}

export function getFormulaEngine(): RaceEngine | null {
  return typeof window !== 'undefined'
    ? ((window as unknown as { __FORMULA__?: { engine?: RaceEngine | null } })
        .__FORMULA__?.engine ?? null)
    : null
}

export interface RaceSessionOptions {
  circuit: RaceCircuit
  cars: RaceCar[]
  totalLaps?: number
  playerIndex?: number
  field?: OpponentField | null
  environment?: RaceEnvironment | null
  weather?: WeatherLike | null
  engine?: RaceEngine | null
  sessionType?: string
  format?: string
  difficulty?: string
  ui?: boolean | 'auto'
  seed?: number
}

export interface BeginSessionOptions {
  laps?: number
  minutes?: number
  formation?: boolean
  formationMetres?: number
  playerSlot?: number | null
  seedGrid?: boolean
  lights?: boolean
}

interface TraceRing {
  p: Float64Array
  t: Float64Array
  head: number
  count: number
  last: number
}

interface PitState {
  phase: 'in' | 'brake' | 'stop' | 'out'
  s: number
  lat: number
  laneLat: number
  boxS: number
  exitS: number
  speed: number
  hold: number
  work: number
  lift: number
  wheelOff: number
  compound: TyreCompound
  penaltyHold: number
  t: number
  fitted?: boolean
}

export interface StrategyStop {
  lap: number
  compound: TyreCompound
}

export interface StrategyPlan {
  stops: StrategyStop[]
}

interface PenaltyRecord {
  seconds: number
  reason: string
  lap: number
}

export interface RaceControlMessage {
  title: string
  text: string
  kind: string
  ttl: number
  t: number
}

export interface Incident {
  sector: number
  kind: string
  ttl: number
  by?: number
}

export interface SafetyCarState {
  active: boolean
  phase: string
  timer: number
  lapsLeft: number
}

export interface VscState {
  active: boolean
  timer: number
  ending?: number
}

export interface MarshalBinding {
  mesh: MarshalMesh
  cell: MarshalCell
  sectors: Int8Array
  shown: Int8Array
}

export interface ReferenceLap {
  cum: Float64Array
  timeAt(s: number): number
  lap: number
  sectors: number[]
  splits: number[]
}

export interface FormationState {
  t: number
  total: number
  dist: number
  s0: number
}

export interface RaceCarState {
  trace: TraceRing
  index: number
  code: string
  name: string
  number: number
  team: string
  teamShort: string
  colour: string

  lapsDone: number
  lap: number
  sector: number
  lapStart: number
  sectorStart: number
  lastLap: number
  bestLap: number
  currentSectors: number[]
  lastSectors: number[]
  lastSectorStatus: string[]
  shownSectors: number[]
  shownStatus: string[]
  bestSectorTimes: number[]
  sectorStatus: string[]
  timingArmed: boolean
  lapValid: boolean
  deletedLaps: number

  lastS: number
  progress: number
  position: number
  gap: number
  interval: number
  lapped: boolean

  compound: TyreCompound
  tyreAge: number
  tyreLife: number
  fuel: number
  fuelStart: number
  pit: boolean
  pitRequests: number
  pitStops: number
  pitState: PitState | null
  drs: boolean
  drsOpen: boolean
  drsArmed: number
  penalty: number
  penaltyServed: number
  penalties: PenaltyRecord[]
  warnings: number
  offTrackTimer: number
  blue: boolean
  retired: boolean
  out: boolean
  finished: boolean
  finishTime: number
  jumpStart: boolean
  parkS: number | null
  parkLat: number
  startProgress: number
  grid: number
  points: number
  _L: number

  lastLapRaw?: number
  lastLapDeleted?: boolean
  lineTime?: number
  offFlagged?: boolean
  offSide?: number
  pitRequested?: boolean
  pitCompound?: TyreCompound
  tyreFittedLap?: number
  plan?: StrategyPlan
  gapText?: string
  heldSectors?: number[]
  _massTimer?: number
  speedFlag?: boolean
  pitTime?: number
  drsDetectGap?: number
  retireReason?: string
}

export interface FastestLap {
  code: string
  index: number
  time: number
  colour: string
  lap: number
}

export interface ClassificationRow {
  index: number
  code: string
  name: string
  number: number
  team: string
  colour: string
  grid: number
  laps: number
  best: number
  elapsed: number
  penalty: number
  retired: boolean
  out: boolean
  stops: number
  compound: TyreCompound
  warnings: number
  position?: number
  gap?: number
  timeText?: string
  points?: number
  bestText?: string
  fastest?: boolean
}

export interface StandingSnapshot {
  index: number
  code: string
  name: string
  number: number
  colour: string
  position: number
  gap: number | null
  interval: number | null
  gapText?: string
  compound: TyreCompound
  tyreAge: number
  pit: boolean
  drs: boolean
  blue: boolean
  retired: boolean
  out: boolean
  penalty: number
}

export interface RaceSnapshot {
  phase: string
  sessionType: string
  sessionLabel: string
  sessionShort: string
  sessionTimeText: string
  sessionRemaining: number
  lap: number
  lapsDone: number
  totalLaps: number
  currentLapText: string
  lastLapText: string
  bestLapText: string
  sectorStatus: string[]
  sectorTimes: number[]
  sectorIndex: number
  sectorLive: number
  prevSectorTimes: number[] | undefined
  lapsRemaining: number
  weatherLabel: string | null
  delta: number
  deltaText: string
  flag: string
  sectorFlags: string[]
  drsEnabled: boolean
  bestOverall: number
  fastestLap: FastestLap | null
  playerCode: string
  countdown: number
  lights: number
  banner: string | null
  message: RaceControlMessage | null
  penalty: number
  warnings: number
  pitting: boolean
  pitPhase: string | null
  pitLimiter: boolean
  safetyCar: boolean
  vsc: boolean
  classification: ClassificationRow[] | null
  standings: StandingSnapshot[]
}

export interface FrontEndConfig {
  format: string
  driver: number
  livery: number
  circuit: number
  weather: string
  difficulty: string
  laps: number
  gridSlot: number
  camera: string
  hud: boolean
  glass: boolean
  volume: number
  assists: boolean
  quality: QualityTier
}

export interface WeatherSwatchInput {
  rain?: number
  wetness?: number
  cloudCoverage?: number
}

/** Championship points for the top ten, plus the fastest-lap bonus. */
