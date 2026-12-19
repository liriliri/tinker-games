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
  exhaust: THREE.MeshPhysicalMaterial
  tyre: THREE.MeshPhysicalMaterial
  glass: THREE.MeshPhysicalMaterial
  cockpitTrim: THREE.MeshPhysicalMaterial
  brakeDisc: THREE.MeshPhysicalMaterial
  brakeDuct: THREE.MeshPhysicalMaterial
  caliper: THREE.MeshPhysicalMaterial
  rainLight: THREE.MeshStandardMaterial
  haloTip: THREE.MeshPhysicalMaterial
  decal: THREE.MeshStandardMaterial
  extra: THREE.Material[]
  helmet?: THREE.Material
  [key: string]:
    | THREE.Material
    | THREE.Material[]
    | ((...args: never[]) => unknown)
    | undefined
  decorate(entry: CarEntry): THREE.Group
  setBrakeHeat(t: number): void
  setRainLight(on: boolean): void
  setWetness(w: number): void
  setRainLightColour(hex: THREE.ColorRepresentation): void
  dispose(): void
}
