import type { TeamDecalMaterials } from '../livery/decals'
import type { CarEntry } from '../types'
import * as THREE from 'three'

export interface CarMaterials extends TeamDecalMaterials {
  carbon: THREE.MeshPhysicalMaterial
  carbonMatte: THREE.MeshPhysicalMaterial
  paint: THREE.MeshPhysicalMaterial
  paintSecondary: THREE.MeshPhysicalMaterial
  accent: THREE.MeshPhysicalMaterial
  metal: THREE.MeshPhysicalMaterial
  darkMetal: THREE.MeshPhysicalMaterial
  titanium: THREE.MeshPhysicalMaterial
  rainLight: THREE.MeshBasicMaterial
  exhaust: THREE.MeshPhysicalMaterial
  tyre: THREE.MeshPhysicalMaterial
  glass: THREE.MeshPhysicalMaterial
  cockpitPanel: THREE.MeshPhysicalMaterial
  cockpitTrim: THREE.MeshPhysicalMaterial
  cockpitWell: THREE.MeshPhysicalMaterial
  brakeDisc: THREE.MeshPhysicalMaterial
  brakeDuct: THREE.MeshPhysicalMaterial
  caliper: THREE.MeshPhysicalMaterial
  decal: THREE.MeshStandardMaterial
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
