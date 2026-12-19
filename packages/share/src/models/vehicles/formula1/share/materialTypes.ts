/**
 * The shapes the material bundle is built from.
 */

import type { TeamDecalMaterials } from './liveryDecals'
import type { CarEntry } from './types'
import * as THREE from 'three'

export interface MipLevel {
  data: Uint8Array
  width: number
  height: number
}

/** Baked weave texture set (shared 0.25 m tile). */
export interface WeaveTextureSet {
  map: THREE.DataTexture
  normalMap: THREE.DataTexture
  ormMap: THREE.DataTexture
  anisotropyMap: THREE.DataTexture
}

/** The raw carbon weave maps returned by `carbonWeaveMaps`. */
export interface CarbonWeaveMaps extends WeaveTextureSet {
  worldSize: number
}

/**
 * Per-car material bundle returned by `createCarMaterials`.
 *
 * Every material bucket used by `buildChassisGeometry()` is a named property;
 * the remaining entries are the halo tip sleeve, the per-car decorator and the
 * runtime controls (brake heat, rain light, wetness, disposal).
 */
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
  /** Materials created lazily by `decorate()`; disposed with the bundle. */
  extra: THREE.Material[]
  /** Attached by `CarModel` for the per-driver helmet bucket. */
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

// ---------------------------------------------------------------------------
// Bakes
// ---------------------------------------------------------------------------
