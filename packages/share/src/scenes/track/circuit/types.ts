import * as THREE from 'three'
import type { Sample, TrackDefinition } from 'tinker-share/scenes/track'
export type * from 'tinker-share/scenes/track/types'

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

export interface CircuitOptions {
  width?: number
  track?: TrackDefinition
  trackId?: string
  detail?: 'high' | 'low'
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
