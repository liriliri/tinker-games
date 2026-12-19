/**
 * The shapes the wheel set is built from.
 */

import * as THREE from 'three'

/**
 * The material bundle this module reads: a structural subset of the bundle
 * exported by `car/materials.ts` — only the buckets the wheels touch, plus the
 * shared brake-heat hook.
 */
export interface WheelMaterials {
  carbonMatte: THREE.MeshPhysicalMaterial
  paint: THREE.MeshPhysicalMaterial
  paintSecondary: THREE.MeshPhysicalMaterial
  metal: THREE.MeshPhysicalMaterial
  darkMetal: THREE.MeshPhysicalMaterial
  titanium: THREE.MeshPhysicalMaterial
  tyre: THREE.MeshPhysicalMaterial
  brakeDisc: THREE.MeshPhysicalMaterial
  brakeDuct: THREE.MeshPhysicalMaterial
  caliper: THREE.MeshPhysicalMaterial
  setBrakeHeat(t: number): void
}

/** The chassis object the wheel group is parented onto. */
interface WheelChassis {
  add(...objects: THREE.Object3D[]): unknown
}

/** Options accepted by `buildWheelSet`. */
export interface WheelOptions {
  frontZ: number
  rearZ: number
  frontTrack: number
  rearTrack: number
  chassis?: WheelChassis
  detail?: string
}

/** One member of a corner's double-wishbone linkage. */
export interface WheelLink {
  /** Chassis-side pickup, car-local. */
  a: THREE.Vector3
  /** Upright-side pickup, relative to the hub. */
  b: THREE.Vector3
  chord: number
  thick: number
  /** The link swings with the steering angle. */
  steers?: boolean
  /** Hook for links that genuinely are exposed metal. */
  bare?: boolean
  /** Hook for links that should be shaded dark. */
  dark?: boolean
}

/** Everything this module keeps for one corner. */
export interface Wheel {
  front: boolean
  side: number
  hubX: number
  z: number
  halfWidth: number
  restY: number
  travelPivot: THREE.Group
  steerPivot: THREE.Group
  spinGroup: THREE.Group
  links: WheelLink[]
  linkMeshes: THREE.Mesh[] | null
  tyreMat: THREE.MeshPhysicalMaterial
  discMat: THREE.MeshPhysicalMaterial
  marbles: THREE.InstancedMesh | null
  blurPlane: THREE.Mesh | null
  spin: number
  prevSpin: number
  travel: number
  squash: number
}

/** One corner's placement on the car. */
export interface CornerSpec {
  front: boolean
  side: number
  z: number
  track: number
}

/** The three texture slots the tyre maps are baked into. */
export interface TyreMaps {
  map: THREE.CanvasTexture
  normalMap: THREE.CanvasTexture
  ormMap: THREE.CanvasTexture
}

/** Texture slots that the link material clones and retiles. */
export const LINK_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'aoMap',
  'roughnessMap',
  'metalnessMap',
  'clearcoatNormalMap',
] as const
