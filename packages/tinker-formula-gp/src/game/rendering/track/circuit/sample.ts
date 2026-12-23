import * as THREE from 'three'
import type { Sample } from './types'

/**
 * A blank sample, for the callers that want a scratch vector to fill.
 *
 * The circuit's own `sampleAt` returns one of these when no scratch is
 * supplied, and the builders keep a module-level one so the hot paths do not
 * allocate.
 */
export function emptySample(): Sample {
  return {
    s: 0,
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    curvature: 0,
    banking: 0,
    racing: 0,
    width: 0,
    corner: -1,
  }
}
