import type { MeshPhysicalNodeMaterial } from 'three/webgpu'
import type { DetailLevel } from '../types'
import type { Canvas2D } from '../../../../../lib/textures/canvas'
import type { TyreDeformationUniforms } from '../../../../../shaders/deformation/tyreDeformation.tsl'
import * as THREE from 'three'

export interface WheelMaterials {
  carbonMatte: MeshPhysicalNodeMaterial
  paint: MeshPhysicalNodeMaterial
  paintSecondary: MeshPhysicalNodeMaterial
  metal: MeshPhysicalNodeMaterial
  darkMetal: MeshPhysicalNodeMaterial
  titanium: MeshPhysicalNodeMaterial
  tyre: MeshPhysicalNodeMaterial
  brakeDisc: MeshPhysicalNodeMaterial
  brakeDuct: MeshPhysicalNodeMaterial
  caliper: MeshPhysicalNodeMaterial
  setBrakeHeat(t: number): void
}

interface WheelChassis {
  add(...objects: THREE.Object3D[]): unknown
}

export interface WheelOptions {
  frontZ: number
  rearZ: number
  frontTrack: number
  rearTrack: number
  chassis?: WheelChassis
  detail?: DetailLevel
}

export interface WheelLink {
  // Chassis-local pickup.
  a: THREE.Vector3
  // Upright pickup relative to the hub.
  b: THREE.Vector3
  chord: number
  thick: number
  steers?: boolean
}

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
  linkOffset: number
  tyre: THREE.Mesh
  deformation: TyreDeformationUniforms
  tyreMat: MeshPhysicalNodeMaterial
  discMat: MeshPhysicalNodeMaterial | null
  marbles: THREE.InstancedMesh | null
  blurPlane: THREE.Mesh | null
  spin: number
  prevSpin: number
  travel: number
  squash: number
}

export interface CornerSpec {
  front: boolean
  side: number
  z: number
  track: number
}

export interface TyreMaps {
  map: THREE.CanvasTexture<Canvas2D>
  normalMap: THREE.CanvasTexture<Canvas2D>
  ormMap: THREE.CanvasTexture<Canvas2D>
}

export const LINK_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'aoMap',
  'roughnessMap',
  'metalnessMap',
  'clearcoatNormalMap',
] as const
