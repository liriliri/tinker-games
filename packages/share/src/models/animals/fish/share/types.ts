import type * as T from 'three'
import type { MeshStandardNodeMaterial, Node } from 'three/webgpu'

export interface Anatomy {
  model: T.Group
  section(x: number): T.Vector3
  midline(x: number): number
  muzzle(x: number, y: number): number
  curve: T.CatmullRomCurve3
  addFlexible(geometry: T.BufferGeometry, material: T.Material): void
  skinMesh: T.Mesh<T.BufferGeometry, MeshStandardNodeMaterial>
  finColor: T.Color
}

export interface FishMarkingsContext {
  x: Node<'float'>
  v: Node<'float'>
  flankCoords: Node<'vec2'>
  restHeight: Node<'float'>
  pigment: Node<'vec3'>
}

export interface FishMarkingsResult {
  pigment: Node<'vec3'>
  coverageScale?: Node<'float'>
  emission?: Node<'float'>
}

export interface Profile {
  /** Species key — unique per fish. */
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
  scaleDensity?: [number, number]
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
  markings(ctx: FishMarkingsContext): FishMarkingsResult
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
