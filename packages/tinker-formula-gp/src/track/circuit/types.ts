/**
 * Circuit layout types: the authored polygon, the sampled track, and the
 * ribbon buffers the road and kerb meshes are built from.
 */
import * as THREE from 'three'
/** Kerb style requested by a layout vertex. */
export type KerbKind = 'none' | 'standard' | 'apex' | 'negative'

/** One authored corner vertex of the layout polygon. */
export interface LayoutVertex {
  name: string
  x: number
  z: number
  y: number
  r: number
  width: number
  kerb: KerbKind
  bank?: number
  sausage?: boolean
  negative?: boolean
}

/** One sampled station of the centreline — the source of truth for the track. */
export interface Sample {
  s: number
  position: THREE.Vector3
  tangent: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
  curvature: number
  banking: number
  racing: number
  width: number
  corner: number
}

/** Named corner table entry exposed through `circuit.corners`. */
export interface CornerInfo {
  index: number
  layoutIndex: number
  name: string
  number: number
  sIn: number
  sOut: number
  sApex: number
  length: number
  radius: number
  side: number
  peakCurvature: number
  bank: number
  width: number
  kerb: KerbKind
  sausage: boolean
  negative: boolean
}

/** A DRS zone, as exposed through `circuit.drsZones`. */
export interface DrsZone {
  detectS: number
  startS: number
  endS: number
  length: number
}

/** Result of `circuit.nearest()`. */
export interface NearestResult {
  s: number
  lateral: number
  height: number
  surfaceY: number
  sample: Sample
}

/** Result of `circuit.surfaceAt()`. */
export interface SurfaceProbe {
  type: 'track' | 'kerb' | 'sausage' | 'verge' | 'runoff'
  grip: number
  drag: number
  rumble: number
}

/** Result of `circuit.gridSlot()`. */
export interface GridSlot {
  s: number
  lateral: number
  position: THREE.Vector3
  heading: number
  tangent: THREE.Vector3
}

/** Constructor options for `Circuit`. */
export interface CircuitOptions {
  width?: number
}

export interface FilletCorner {
  cur: LayoutVertex
  start: THREE.Vector2
  end: THREE.Vector2
  centre: THREE.Vector2
  radius: number
  a0: number
  sweep: number
  turn: number
  side: number
}

export interface FilletResult {
  pts: THREE.Vector2[]
  owner: number[]
  corners: FilletCorner[]
  cum: Float32Array
  perimeter: number
}

export interface RibbonBuffer {
  pos: number[]
  uv: number[]
  col: number[]
  idx: number[]
  base: number
}

export interface RibbonProfilePoint {
  lat: number
  h: number
  v: number
  tint?: number
  skirt?: number
}

export type KerbProfilePoint =
  | { lat: number; h: number; v: number; tint: number; skirt?: undefined }
  | { lat: number; skirt: number; v: number; tint: number; h?: undefined }

export interface KerbRow {
  d: number
  drop: number
  m: number
  col: readonly number[]
  shade: number
  dirt: number
}
