/** Camera contracts: the circuit slice, telemetry and mode options. */
import * as THREE from 'three'
import type { CarModel } from 'tinker-share/models/vehicles/formula1'

/** Minimal structural view of `Circuit` used by the camera system. */
export interface CameraCircuit {
  group?: THREE.Object3D
  wrapS(s: number): number
  curvatureAt(s: number): number
  pointAt?(s: number, lateral?: number, lift?: number): THREE.Vector3
  sampleAt?(s: number): { width: number; curvature: number }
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

export interface FollowTarget {
  formation?: boolean
  driver?: CarModel['driver']
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  speed?: number
  telemetry?: CameraTelemetry | null
}

export interface CameraRigOptions {
  circuit?: CameraCircuit | null
  barrierLimit?: (s: number, side: number) => number
  topSpeed?: number
}

/** Chase framing and spring tunables; every value updates live. */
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
  rollPerG: number
  horizon: number
  floorFrac: number
  ceilFrac: number
  floorZ: number
  ceilY: number
  maxPitch: number
}

/** Cockpit framing tunables; every value updates live. */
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
  helmet: THREE.Vector3
  bumper: THREE.Vector3
  chaseFocus: THREE.Vector3
}
