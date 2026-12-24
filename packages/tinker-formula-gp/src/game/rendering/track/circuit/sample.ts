import * as THREE from 'three'
import type { Sample } from './types'

/**
 * Blank sample for callers that want scratch vectors to fill; `sampleAt` returns
 * one when no scratch is supplied, and builders keep module-level ones so hot
 * paths do not allocate.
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
