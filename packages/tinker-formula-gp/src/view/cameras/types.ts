/** Camera contracts: the circuit slice, telemetry and mode options. */
import * as THREE from 'three'

export interface CameraCircuitSample {
  position: THREE.Vector3
  right: THREE.Vector3
  curvature: number
}

/** DRS zone fields the TV plan reads. */
interface CameraCircuitDrsZone {
  endS: number
}

/** Minimal structural view of `Circuit` used by the camera system. */
export interface CameraCircuit {
  step: number
  length: number
  halfWidth: number
  samples: readonly CameraCircuitSample[]
  drsZones?: readonly CameraCircuitDrsZone[]
  group?: THREE.Object3D
  wrapS(s: number): number
  sampleAt(s: number, out?: CameraCircuitSample): CameraCircuitSample
  curvatureAt(s: number): number
  surfaceHeightAt?(x: number, z: number): number
}

/** Telemetry fields read by the solvers, road noise and cockpit interior. */
export interface CameraTelemetry {
  gLat?: number
  gLong?: number
  trackS?: number | null
  onTrack?: boolean
  suspension?: ArrayLike<number>
  steer?: number
  rpmNorm?: number
  speedKph?: number
  gear?: number
  tyreTemp?: ArrayLike<number>
  drs?: boolean
  ers?: number
}

/** Live follow target: the car state passed to `follow()` / `update()`. */
export interface FollowTarget {
  driver?: THREE.Object3D
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  speed?: number
  telemetry?: CameraTelemetry | null
}

/** Options accepted by `CameraRig.setMode`. */
export interface SetModeOptions {
  instant?: boolean
  transition?: number
}

/** Constructor options for `CameraRig`. */
export interface CameraRigOptions {
  circuit?: CameraCircuit | null
  topSpeed?: number
  replaySeconds?: number
}

/** Chase framing / spring tunables (all live). */
export interface ChaseTunables {
  back: number
  backSpeed: number
  height: number
  heightSpeed: number
  fov: number
  fovSpeed: number
  lookAhead: number
  lookAheadSpeed: number
  swing: number
  outside: number
  rollPerG: number
  horizon: number
  floorFrac: number
  ceilFrac: number
  floorZ: number
  ceilY: number
  maxPitch: number
}

/** Cockpit framing tunables (all live). */
export interface CockpitTunables {
  fov: number
  fovSpeed: number
  pitch: number
  visor: number
  interior: boolean
  lookInto: number
}

/** Per-rig copies of the car-local mount points. */
export interface CameraMounts {
  cockpitEye: THREE.Vector3
  haloCam: THREE.Vector3
  tcam: THREE.Vector3
  bumper: THREE.Vector3
  chaseFocus: THREE.Vector3
}

/** One entry in the generated world-feed camera plan. */
export interface TvCamera {
  s: number
  aimS: number
  position: THREE.Vector3
  side: number
  kind: 'apron' | 'tower' | 'straight'
  lead: number
  trail: number
  seed: number
  minFov: number
  maxFov: number
}

/** Telemetry stored with a replay sample. */
interface ReplayTelemetry {
  gLat: number
  gLong: number
  trackS: number
  onTrack: boolean
}

/** Sample returned by `ReplayBuffer.sample(t)`. */
export interface ReplaySample {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  speed: number
  telemetry: ReplayTelemetry
}

/** Options for `ReplayBuffer`. */
export interface ReplayBufferOptions {
  seconds?: number
  hz?: number
}

// --------------------------------------------------------------------------
