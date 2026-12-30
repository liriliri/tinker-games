/** Shared helpers and constants for terrain, run-off, verge and service road. */
import * as THREE from 'three'
import { turfGrade } from 'tinker-share/shaders/surfaces/turfGrade'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { turf } from 'tinker-share/textures/terrain/turf'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import { clamp, lerp } from 'tinker-share/lib/math'
import { decimateSpan } from '../../layout'
import { emptySample } from '../../circuit/sample'
import type { Environment } from '../environment'
import { pitDepth } from './pitlane'

export const rowSample = emptySample()
export const _siteProbe = new THREE.Vector3()
export const TURF_ALBEDO_TRIM = 0x8587a2
export const FAR_TERRAIN_REACH = 800

function previewCorridorRows(env: Environment, side: number): number[] {
  const c = env.circuit
  const { samples, step } = c
  const n = samples.length
  const maxSpan = Math.max(1, Math.floor(32 / step))
  return decimateSpan(n, maxSpan, (start, i, end) => {
    const a = samples[start]
    const b = samples[end % n]
    const ixA = env._ci(start, side)
    const ixB = env._ci(end % n, side)
    const sample = samples[i]
    const ix = env._ci(i, side)
    const t = (i - start) / (end - start)
    const outerLat = env.corr.barrier[ix] + env.corr.tail[ix]
    const centerError = Math.hypot(
      sample.position.x - lerp(a.position.x, b.position.x, t),
      sample.position.z - lerp(a.position.z, b.position.z, t),
    )
    const edgeError =
      outerLat *
      Math.hypot(
        sample.right.x - lerp(a.right.x, b.right.x, t),
        sample.right.z - lerp(a.right.z, b.right.z, t),
      )
    const heightError = Math.abs(
      sample.position.y - lerp(a.position.y, b.position.y, t),
    )
    const runoffError = Math.abs(
      env.corr.runoff[ix] - lerp(env.corr.runoff[ixA], env.corr.runoff[ixB], t),
    )
    const gravelError = Math.abs(
      env.corr.gravel[ix] - lerp(env.corr.gravel[ixA], env.corr.gravel[ixB], t),
    )
    const paintError = Math.abs(
      env.corr.paint[ix] - lerp(env.corr.paint[ixA], env.corr.paint[ixB], t),
    )
    const barrierError = Math.abs(
      env.corr.barrier[ix] -
        lerp(env.corr.barrier[ixA], env.corr.barrier[ixB], t),
    )
    const tailError = Math.abs(
      env.corr.tail[ix] - lerp(env.corr.tail[ixA], env.corr.tail[ixB], t),
    )
    const pitError =
      side < 0
        ? Math.abs(
            pitDepth(c, sample.s) - lerp(pitDepth(c, a.s), pitDepth(c, b.s), t),
          )
        : 0
    return Math.max(
      (centerError + edgeError) / 0.25,
      heightError / 0.05,
      runoffError / 0.35,
      barrierError / 0.35,
      tailError / 0.6,
      gravelError / 0.08,
      paintError / 0.08,
      pitError / 0.15,
    )
  })
}

export function previewServiceRoadRun(
  env: Environment,
  side: number,
  run: number[],
): number[] {
  const { samples, step } = env.circuit
  const maxSpan = Math.max(1, Math.floor(32 / step))
  return decimateSpan(run.length - 1, maxSpan, (start, k, end) => {
    const iA = run[start] % samples.length
    const iB = run[end] % samples.length
    const i = run[k] % samples.length
    const a = samples[iA]
    const b = samples[iB]
    const sample = samples[i]
    const ixA = env._ci(iA, side)
    const ixB = env._ci(iB, side)
    const ix = env._ci(i, side)
    const t = (k - start) / (end - start)
    const outerLat = env.corr.barrier[ix] + 7.9
    const centerError = Math.hypot(
      sample.position.x - lerp(a.position.x, b.position.x, t),
      sample.position.z - lerp(a.position.z, b.position.z, t),
    )
    const edgeError =
      outerLat *
      Math.hypot(
        sample.right.x - lerp(a.right.x, b.right.x, t),
        sample.right.z - lerp(a.right.z, b.right.z, t),
      )
    const heightError = Math.abs(
      sample.position.y - lerp(a.position.y, b.position.y, t),
    )
    const barrierError = Math.abs(
      env.corr.barrier[ix] -
        lerp(env.corr.barrier[ixA], env.corr.barrier[ixB], t),
    )
    return Math.max(
      (centerError + edgeError) / 0.25,
      heightError / 0.05,
      barrierError / 0.35,
    )
  }).map((k) => run[k])
}

export function cornerRows(env: Environment, side: number): number[] {
  const c = env.circuit
  if (c.detail === 'low') return previewCorridorRows(env, side)
  const n = c.samples.length
  const rows: number[] = []
  for (let i = 0; i < n; i++) {
    const a = c.samples[i]
    const b = c.samples[(i + 1) % n]
    const ix = env._ci(i, side)
    const outerLat = env.corr.barrier[ix] + env.corr.tail[ix]
    const k = Math.max(Math.abs(a.curvature), Math.abs(b.curvature))
    const outside = Math.sign(a.curvature + b.curvature) !== side
    const arc = c.step * (outside ? 1 + k * outerLat : 1)
    const turn = Math.acos(clamp(a.right.dot(b.right), -1, 1))
    const segs =
      turn < 0.02 && (!outside || arc <= 2.4)
        ? 1
        : clamp(Math.ceil(Math.max(arc / 1.4, turn / 0.03)), 1, 6)
    for (let s = 0; s < segs; s++) rows.push(i + s / segs)
  }
  rows.push(n)
  return rows
}

export function turfMaps() {
  return assets.maps('env/turfMaps', () => {
    const { map, normalMap } = turf.create()
    return { map, normalMap }
  })
}

// Keep the diffuse response to sky and floodlights while suppressing the
// polished-looking specular lobe on soil, stone and short grass.
function matteTurf(material: THREE.MeshStandardMaterial) {
  chainCompile(material, 'matte-turf-detail', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
        reflectedLight.directSpecular *= 0.28;
        reflectedLight.indirectSpecular *= 0.32;`,
    )
  })
  return material
}

// Both sides of the verge boundary use the same world-space turf shading.
export function createTrackTurf() {
  const material = matteTurf(
    turfGrade.apply(
      new THREE.MeshStandardMaterial({
        ...turfMaps(),
        color: TURF_ALBEDO_TRIM,
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.5,
        dithering: true,
      }),
      {
        key: 'field',
        albedoRetention: 0.58,
        stochasticTiling: true,
        shadow: 0x1f251d,
        mid: 0x374032,
        dry: 0x69654c,
        dirt: 0x6e5e49,
        groundPatchAmount: 0.78,
        macroA: 0.0125,
        macroB: 0.0016,
        stripeMetres: 2.6,
        stripeAmount: 0.03,
        stripeWorld: true,
        stripeAngle: 0.62,
        fine: 0.14,
      },
    ),
  )
  material.normalScale.set(0.85, 0.85)
  return material
}
