export interface MixProfile {
  engine: number
  intake: number
  turbo: number
  gearbox: number
  tyre: number
  surface: number
  wind: number
  opponents: number
  reverb: number
  tone: number
  width: number
}

/**
 * Per-mix trims: `tone` is the air-absorption low-pass in Hz and `opponents`
 * scales the spatial bus; modes crossfade, never switch.
 */
export const MIX_MODES: Record<string, MixProfile> = {
  onboard: {
    engine: 1.0,
    intake: 1.15,
    turbo: 1.2,
    gearbox: 1.0,
    tyre: 0.8,
    surface: 1.1,
    wind: 2.1,
    opponents: 0.5,
    reverb: 0.3,
    tone: 15000,
    width: 0.35,
  },
  chase: {
    engine: 0.92,
    intake: 0.85,
    turbo: 0.85,
    gearbox: 0.62,
    tyre: 1.0,
    surface: 0.85,
    wind: 0.75,
    opponents: 0.85,
    reverb: 0.55,
    tone: 12000,
    width: 0.75,
  },
}

export const MODE_TO_MIX: Record<string, string> = {
  helmet: 'onboard',
  cockpit: 'onboard',
  rear: 'onboard',
  highChase: 'chase',
  chase: 'chase',
}

export type EarlyTap = readonly [number, number]

export interface SpaceProfile {
  seconds: number
  decay: number
  predelay: number
  damping: number
  gain: number
  early: readonly EarlyTap[]
}

export const SPACES: Record<string, SpaceProfile> = {
  open: {
    seconds: 1.05,
    decay: 5.4,
    predelay: 0.014,
    damping: 2.6,
    gain: 0.55,
    early: [
      [0.021, 0.16],
      [0.037, 0.1],
      [0.061, 0.07],
    ],
  },
  stands: {
    seconds: 1.9,
    decay: 3.1,
    predelay: 0.01,
    damping: 1.7,
    gain: 0.85,
    early: [
      [0.012, 0.42],
      [0.019, 0.3],
      [0.028, 0.24],
      [0.041, 0.17],
      [0.058, 0.12],
    ],
  },
  pit: {
    seconds: 2.1,
    decay: 2.7,
    predelay: 0.006,
    damping: 3.1,
    gain: 1.0,
    early: [
      [0.005, 0.55],
      [0.009, 0.4],
      [0.015, 0.33],
      [0.022, 0.26],
      [0.031, 0.2],
      [0.044, 0.15],
    ],
  },
}

export interface Vec3Like {
  x: number
  y: number
  z: number
}

export interface AudioVehicleConfig {
  redline: number
  wheelRadius?: number
}

export interface AudioVehicleControls {
  throttle?: number
  brake?: number
  ers?: boolean | number
}

export interface VehicleLike {
  cfg?: AudioVehicleConfig | null
  rpm?: number
  controls?: AudioVehicleControls | null
  gLong?: number
  ers?: number
  gear?: number
  drsActive?: boolean
  speed?: number
  slipAngle?: ArrayLike<number> | null
  slipRatio?: ArrayLike<number> | null
  lockup?: ArrayLike<number> | null
  brakeTemp?: ArrayLike<number> | null
  trackLateral?: number
  trackS?: number
  position: Vec3Like
}

export interface Matrix4Like {
  elements: ArrayLike<number>
}

export interface BoundingBoxLike {
  min: Vec3Like
  max: Vec3Like
}

export interface BufferGeometryLike {
  boundingBox?: BoundingBoxLike | null
  computeBoundingBox?: () => void
}

export interface MeshLike {
  geometry?: BufferGeometryLike | null
  matrixWorld: Matrix4Like
  updateWorldMatrix?: (updateParents: boolean, updateChildren: boolean) => void
}

export interface Aabb {
  x0: number
  y0: number
  z0: number
  x1: number
  y1: number
  z1: number
}

export interface CameraLike {
  matrixWorld: Matrix4Like
}

export interface CameraRigLike {
  mode?: string | null
}

export interface FieldCarLike {
  vehicle: VehicleLike
}

export interface FieldLike {
  cars?: FieldCarLike[] | null
}

export interface CircuitLike {
  halfWidth?: number
}

export interface EnvironmentLike {
  grandstands?: MeshLike[] | null
  pitFrom?: number
  pitTo?: number
}

export interface WorldLike {
  camera?: CameraLike | null
  rig?: CameraRigLike | null
  field?: FieldLike | null
  circuit?: CircuitLike | null
  environment?: EnvironmentLike | null
}

export type EngineAudioContext = AudioContext | OfflineAudioContext

export interface EngineAudioOptions {
  context?: EngineAudioContext | null
  enabled?: boolean
  volume?: number
  voices?: number
}

export interface WaveSet {
  low: PeriodicWave
  mid: PeriodicWave
  high: PeriodicWave
  cut: PeriodicWave
  rib: PeriodicWave
}

export interface OscillatorPair {
  osc: OscillatorNode
  gain: GainNode
}

export interface OpponentSlot {
  c: FieldCarLike | null
  d2: number
}

export interface BurstOptions {
  freq?: number
  Q?: number
  gain?: number
  decay?: number
  type?: BiquadFilterType
  at?: number
  attack?: number
  am?: number
}

export interface ThumpOptions {
  freq?: number
  gain?: number
  decay?: number
  at?: number
  type?: OscillatorType
}

export interface FiringWaveOptions {
  angles?: readonly number[]
  width?: number
  harmonics?: number
  scatter?: number
  spread?: number
  seed?: string
}

export interface ImpulseResponseOptions {
  seconds?: number
  decay?: number
  predelay?: number
  damping?: number
  early?: readonly EarlyTap[]
  seed?: string
}

export interface OscillatorPairOptions {
  wave?: PeriodicWave
  type?: OscillatorType
  frequency?: number
  destination?: AudioNode
}

export type AudioContextCtor = new (
  contextOptions?: AudioContextOptions,
) => AudioContext

export interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: AudioContextCtor
}
