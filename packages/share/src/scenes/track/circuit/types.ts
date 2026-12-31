import * as THREE from 'three'
import type { Sample, TrackDefinition } from 'tinker-share/scenes/track'
import type { PreparedCircuitLayout } from '../circuitLayout'
export type * from 'tinker-share/scenes/track/types'

export type { DrsZone } from '../circuitLayout'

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
  layout?: PreparedCircuitLayout
}

export type { RibbonBuffer } from '../../../lib/models/ribbon'
