import * as THREE from 'three'
import type { Ctx2D } from 'tinker-share/lib/textures/canvas'
import type { TrackDefinition } from '../../circuit/types'

/** Clip to a rectangle and move the origin to its top-left for panel-local drawing. */
export function clipTo(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.translate(x, y)
}

/** `options.colours` fills the per-instance colour attribute. */
export function instancedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: readonly THREE.Matrix4[],
  options: {
    name?: string
    castShadow?: boolean
    receiveShadow?: boolean
    colours?: readonly number[]
  } = {},
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(geometry, material, matrices.length)
  if (options.name !== undefined) inst.name = options.name
  if (options.castShadow) inst.castShadow = true
  if (options.receiveShadow) inst.receiveShadow = true
  matrices.forEach((m, i) => inst.setMatrixAt(i, m))
  inst.instanceMatrix.needsUpdate = true
  if (options.colours) {
    inst.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(options.colours),
      3,
    )
    inst.instanceColor.needsUpdate = true
  }
  return inst
}

export function panelEdge(ctx: Ctx2D, w: number, h: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.42)'
  ctx.fillRect(w - Math.max(2, w * 0.006), 0, Math.max(2, w * 0.006), h)
}

export interface EnvironmentCircuitSample {
  width: number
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

interface EnvironmentDrsZone {
  startS: number
  detectS: number
}

export interface EnvironmentCircuit {
  id: string
  readonly detail?: 'high' | 'low'
  readonly siteDepression?: number
  track?: Pick<
    TrackDefinition,
    | 'street'
    | 'category'
    | 'environment'
    | 'pitLane'
    | 'grandstands'
    | 'bridges'
    | 'accessSites'
    | 'facilities'
    | 'landmarks'
  >
  samples: EnvironmentCircuitSample[]
  step: number
  length: number
  halfWidth: number
  drsZones: EnvironmentDrsZone[]
  getCoreBounds(): Bounds2D
  wrapS(s: number): number
  sampleIndex(s: number): number
  sampleAt(s: number, out?: EnvironmentCircuitSample): EnvironmentCircuitSample
  nearest(p: THREE.Vector3, hintS?: number): EnvironmentCircuitNearest
}

export type EnvironmentDetail = 'low' | 'medium' | 'high'

export interface EnvironmentOptions {
  detail?: EnvironmentDetail
  showFarShrubs?: boolean
  showPeople?: boolean
  showShortGrass?: boolean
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
  sponsor?: number
  preserveArtwork?: boolean
  wordmarkOnly?: boolean
}

export interface BoardTexturesResult {
  map: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>
  tint?: THREE.CanvasTexture<HTMLCanvasElement | OffscreenCanvas>
}

export interface AerialPerspectiveOptions {
  k?: number
  max?: number
  desat?: number
  key: string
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

export interface TecproPlacement {
  i: number
  side: number
  k: number
  along: number
}

export interface StandPlacement {
  p: THREE.Vector3
  sm: EnvironmentCircuitSample
  side: number
  foundationDepth: number
}

export const STAND_FRONT = 1.6
export const STAND_BACK = 22.2

export interface FlagPlacement {
  p: THREE.Vector3
  q: THREE.Quaternion
  cell?: number
  dryOnly?: boolean
}

export interface CrowdSeat extends FlagPlacement {
  flag: boolean
  scale?: number
  lit?: number
}

export interface PersonPlacement {
  style: number
  p: THREE.Vector3
  q: THREE.Quaternion
  kit: number
  pose: number
  yaw: number
  scale: number
  fill: number
  dryOnly: boolean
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

export const ARMCO = 0,
  TECPRO = 1,
  TYRES = 2,
  WALL = 3

export const CHUNKS = 14

/**
 * Board textures are painted as 4:1 panels, so a panel must occupy
 * `HOARD_H * 4` metres of world or the typography stretches.
 */
export const HOARD_H = 0.9
export const HOARD_REPEAT = HOARD_H * 4

export const FENCE_POST_SPACING = 12.0
export const FENCE_TILE = 0.8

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
