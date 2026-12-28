/** Authored layout, sampled track and ribbon-buffer types. */
import * as THREE from 'three'
type KerbKind = 'none' | 'standard' | 'apex' | 'negative'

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

export interface DrsZone {
  detectS: number
  startS: number
  endS: number
  length: number
}

export interface NearestResult {
  s: number
  lateral: number
  height: number
  surfaceY: number
  sample: Sample
}

export interface GridSlot {
  s: number
  lateral: number
  position: THREE.Vector3
  heading: number
  tangent: THREE.Vector3
}

export type TrackCategory =
  | 'classic'
  | 'endurance'
  | 'desert'
  | 'night'
  | 'airfield'
  | 'oval_road'

export type TrackBiome =
  | 'alpine'
  | 'hills'
  | 'forest'
  | 'forest_autumn'
  | 'tropical'
  | 'countryside'
  | 'desert'
  | 'airfield'
  | 'coastal'

export type TrackTimeOfDay = 'day' | 'night'

export interface TrackDefinition {
  id: string
  nameKey: string
  country?: string
  street?: boolean
  category?: TrackCategory
  biome?: TrackBiome
  defaultTimeOfDay?: TrackTimeOfDay
  startCorner: number
  startBefore: number
  vertices: readonly LayoutVertex[]
}

export interface CircuitOptions {
  width?: number
  track?: TrackDefinition
  trackId?: string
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
