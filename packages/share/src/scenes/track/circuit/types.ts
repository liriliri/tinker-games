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

export type { RibbonBuffer } from '../../../lib/models/ribbon'
