import type * as T from 'three'

export interface Anatomy {
  model: T.Group
  section(x: number): T.Vector3
  midline(x: number): number
  muzzle(x: number, y: number): number
  curve: T.CatmullRomCurve3
  addFlexible(geometry: T.BufferGeometry, material: T.Material): void
  skinMesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
  finColor: T.Color
}

export interface Profile {
  /** Species key — unique per fish, used as the shader program cache key. */
  id: string
  // The trunk runs along +X. Rings specify X, vertical radius and lateral radius.
  rings: [number, number, number][]
  colors: [back: number, flank: number, belly: number, fin: number]
  eye: {
    x: number
    radius: number
    iris: number
    offsetY?: number
    yaw?: number
    pitch?: number
    inset?: number
    glint?: boolean
    sclera?: boolean
  }
  fineScales?: boolean
  scaleDensity?: string
  coverage?: string
  sides?: number
  cheek?(x: number, y: number, z: number): number
  flank?(
    x: number,
    y: number,
    z: number,
    v: number,
  ): [x: number, z: number, textureY: number]
  flex?(y: number): number
  addGills?(body: Anatomy, side: number): void
  markings: string
  emission?: string
  midline?(x: number): number
  muzzle?(x: number, y: number): number
  addTail(tail: T.Group, finColor: T.Color): void
  addBody(body: Anatomy): void
  addSide(body: Anatomy, paddle: T.Group, side: number): void
  addMouth(body: Anatomy): void
  stroke?(fin: T.Object3D, side: number, stroke: number, bend: number): void
}

/** Options every fish model accepts. */
export type FishOptions = { /** Hue rotation in degrees. */ hue?: number } & (
  { origin?: 'center'; length?: number } | { origin: 'native'; length?: never }
)
