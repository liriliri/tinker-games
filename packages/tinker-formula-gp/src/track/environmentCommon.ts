/**
 * Shared types, constants and scratch objects for the environment builder.
 */
import * as THREE from 'three'
// ---- Public structural types ----

export interface EnvironmentCircuitSample {
  s: number
  position: THREE.Vector3
  tangent: THREE.Vector3
  right: THREE.Vector3
  curvature: number
  banking: number
}

export interface EnvironmentCircuitNearest {
  s: number
  lateral: number
  surfaceY: number
}

export interface EnvironmentDrsZone {
  startS: number
  detectS: number
}

export interface EnvironmentCircuit {
  samples: EnvironmentCircuitSample[]
  step: number
  length: number
  halfWidth: number
  drsZones: EnvironmentDrsZone[]
  wrapS(s: number): number
  sampleIndex(s: number): number
  sampleAt(s: number, out?: EnvironmentCircuitSample): EnvironmentCircuitSample
  nearest(p: THREE.Vector3, hintS?: number): EnvironmentCircuitNearest
}

export type EnvironmentDetail = 'low' | 'medium' | 'high'

export interface EnvironmentOptions {
  detail?: EnvironmentDetail
}

export interface CorridorInfo {
  runoff: number
  margin: number
  barrier: number
  tail: number
  type: number
}

// ---- Internal types ----

export interface KitAddOptions {
  x?: number
  y?: number
  z?: number
  rx?: number
  ry?: number
  rz?: number
  colour?: THREE.ColorRepresentation
  uv?: [number, number] | null
  uvo?: [number, number] | null
  dispose?: boolean
  mask?: number
  scale?: [number, number, number] | null
}

export interface KitCylOptions extends KitAddOptions {
  r2?: number
}

export interface Sponsor {
  n: string
  s: string
  bg: string
  fg: string
  ac: string
  mark: number
}

export interface BoardTexturesOptions {
  panels?: number
  aspect?: number
  seed?: number
  height?: number
  mix?: number
}

export interface BoardTexturesResult {
  map: THREE.CanvasTexture
  tint: THREE.CanvasTexture
  texels: number
  panelTexels: number
}

export interface CanvasTextureOptions {
  srgb?: boolean
  wrapS?: THREE.Wrapping
  wrapT?: THREE.Wrapping
}

export interface AerialPerspectiveOptions {
  k?: number
  max?: number
  desat?: number
  key: string
}

export interface TreeMassOptions {
  dark?: number[]
  lit?: number[]
  solid?: number
  chew?: number
  blobs?: number
  relief?: number
  form?: number
  hue?: number
  crown?: number
}

export interface TurfGradeOptions {
  shadow?: THREE.ColorRepresentation
  mid?: THREE.ColorRepresentation
  dry?: THREE.ColorRepresentation
  dirt?: THREE.ColorRepresentation
  stripeMetres?: number
  stripeAxis?: number
  stripeAmount?: number
  uvPerMetre?: number
  stripeWorld?: boolean
  stripeAngle?: number
  macroA?: number
  macroB?: number
  parcelMetres?: number
  parcelAmount?: number
  fine?: number
  key?: string
}

export interface FigurePose {
  ankle: number[]
  knee: number[]
  hip: number[]
  sh: number[]
  elbow: number[]
  wrist: number[]
  foot: number
  split?: number[]
  armSplit?: number[]
  armY?: number[]
  lean?: number
}

export interface Bounds2D {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface CorridorData {
  runoff: Float32Array
  margin: Float32Array
  barrier: Float32Array
  tail: Float32Array
  carve: Float32Array
  gravel: Float32Array
  paint: Float32Array
  type: Uint8Array
  skip: Uint8Array
  n: number
}

export interface BaseField {
  x0: number
  z0: number
  step: number
  nx: number
  nz: number
  y: Float32Array
  d: Float32Array
}

export interface MeshBucket {
  pos: number[]
  uv: number[]
  idx: number[]
  col?: number[]
  base: number
}

export interface TrackRibbonRow {
  p: THREE.Vector3
  t: THREE.Vector3
  r: THREE.Vector3
  s: number
  sa: number
  type: number
  i: number
}

export type EmitColumn = [number, number, number, number, boolean?]

export interface TracksidePost {
  p: THREE.Vector3
  sm: EnvironmentCircuitSample
  side: number
}

export interface RailPostPlacement extends TracksidePost {
  k: number
  gate: boolean
}

export interface TecproPlacement extends TracksidePost {
  k: number
  along: number
}

export interface StandPlacement {
  p: THREE.Vector3
  sm: EnvironmentCircuitSample
  side: number
  s: number
}

export interface FlagPlacement {
  p: THREE.Vector3
  q: THREE.Quaternion
  cell?: number
}

export interface CrowdSeat extends FlagPlacement {
  flag: boolean
  scale?: number
  lit?: number
}

export interface PersonPlacement {
  p: THREE.Vector3
  q: THREE.Quaternion
  kit: number
  pose: number
  yaw: number
  scale: number
  fill: number
}

export interface PaintBucket {
  sp: Sponsor
  pos: number[]
  uv: number[]
  idx: number[]
  base: number
}

export interface SignFace {
  tex: THREE.Texture
  wide: boolean
  list: FlagPlacement[]
}

export interface MassBand {
  mode: 'track' | 'ring'
  r0: number
  r1: number
  n: number
  w: number
  h: number
  key: string
  tex: TreeMassOptions
  tone: [number, number]
}

export interface CityBand {
  mode: 'track' | 'ring'
  kinds: number[]
  n: number
  r0: number
  r1: number
  s0: number
  s1: number
  tone: [number, number]
}

export const UP = new THREE.Vector3(0, 1, 0)

export const ARMCO = 0,
  TECPRO = 1,
  TYRES = 2,
  WALL = 3

export const CHUNKS = 14

/**
 * Advertising geometry. The board texture is painted as 4:1 panels, so a panel
 * MUST occupy `HOARD_H * 4` metres of world or the typography stretches. Every u
 * scale applied to a board texture derives from these three numbers.
 */
export const HOARD_H = 1.2
export const HOARD_PANELS = 15
export const HOARD_REPEAT = HOARD_H * 4 * HOARD_PANELS // 38.4 m

export const FENCE_POST_SPACING = 12.0
export const FENCE_TILE = 0.8
// TecPro element width (1.02 m) plus a 20 mm interlock gap: the pitch a continuous run is laid at.
export const TECPRO_PITCH = 1.04

export const VERGE_TAIL = 16
export const CARVE_DEPTH = 0.45
/** Drop of the verge across its own width — meets the terrain 2 cm proud. */
export const VERGE_DROP = CARVE_DEPTH - 0.035

export const _v = new THREE.Vector3()
export const _v2 = new THREE.Vector3()
export const _v3 = new THREE.Vector3()
export const _qb = new THREE.Quaternion()
export const _q2 = new THREE.Quaternion()
export const _fa = new THREE.Vector3()
export const _fb = new THREE.Vector3()
export const _m = new THREE.Matrix4()
export const _m2 = new THREE.Matrix4()
export const _q = new THREE.Quaternion()
export const _one = new THREE.Vector3(1, 1, 1)
export const _col = new THREE.Color()
