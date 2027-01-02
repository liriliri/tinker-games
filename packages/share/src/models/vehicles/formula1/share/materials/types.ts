import type {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
} from 'three/webgpu'
import type { TeamDecalMaterials } from '../livery/decals'
import type { CarEntry } from '../types'
import * as THREE from 'three'

export interface CarMaterials extends TeamDecalMaterials {
  carbon: MeshPhysicalNodeMaterial
  carbonMatte: MeshPhysicalNodeMaterial
  paint: MeshPhysicalNodeMaterial
  rearWingPaint: MeshPhysicalNodeMaterial
  paintSecondary: MeshPhysicalNodeMaterial
  accent: MeshPhysicalNodeMaterial
  metal: MeshPhysicalNodeMaterial
  darkMetal: MeshPhysicalNodeMaterial
  titanium: MeshPhysicalNodeMaterial
  rainLight: THREE.MeshBasicMaterial
  exhaust: MeshStandardNodeMaterial
  tyre: MeshPhysicalNodeMaterial
  glass: MeshPhysicalNodeMaterial
  cockpitPanel: MeshPhysicalNodeMaterial
  cockpitTrim: MeshPhysicalNodeMaterial
  cockpitWell: MeshPhysicalNodeMaterial
  brakeDisc: MeshPhysicalNodeMaterial
  brakeDuct: MeshPhysicalNodeMaterial
  caliper: MeshPhysicalNodeMaterial
  decal: MeshStandardNodeMaterial
  extra: THREE.Material[]
  [key: string]:
    | THREE.Material
    | THREE.Material[]
    | ((...args: never[]) => unknown)
    | undefined
  decorate(entry: CarEntry): THREE.Group
  setBrakeHeat(t: number): void
  dispose(): void
}
