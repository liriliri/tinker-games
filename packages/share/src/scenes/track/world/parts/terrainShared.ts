/** Shared helpers and constants for terrain, run-off, verge and service road. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { turf } from 'tinker-share/textures/terrain/turf'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import { clamp, lerp } from 'tinker-share/lib/math'
import { decimateSpan } from '../../layout'
import { emptySample } from '../../circuit/sample'
import { tiledMaps } from '../materials'
import type { Environment } from '../environment'
import { pitDepth } from './pitlane'

export const rowSample = emptySample()
export const _siteProbe = new THREE.Vector3()
export const TURF_ALBEDO_TRIM = 0x8587a2
export const PREVIEW_BERM = { innerToe: 8, crest: 18, outerToe: 36, height: 7 }
export const FIELD_PITCH = 158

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
            pitDepth(sample.s, c.length) -
              lerp(pitDepth(a.s, c.length), pitDepth(b.s, c.length), t),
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
    const iA = run[start]
    const iB = run[end]
    const i = run[k]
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
  return assets.maps('env/turfMaps', () => turf.create({ anisotropy: 8 }))
}

// Keep the diffuse response to sky and floodlights while suppressing the
// polished-looking specular lobe on soil, stone and short grass.
export function matteTurf(material: THREE.MeshStandardMaterial) {
  chainCompile(material, 'matte-turf-detail', (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float turfDetailFade = 1.0 - smoothstep(16.0, 65.0, length(vTurfW - cameraPosition));
        if (turfDetailFade > 0.001) {
          vec3 tuftTex = texture2D(map, vMapUv * 2.35 + vec2(0.29, 0.47)).rgb;
          float tuftDetail = dot(tuftTex, vec3(0.26, 0.62, 0.12));
          // Break up the mown surface with small clumps and larger dry patches.
          float patchiness = turfNoise(vTurfW.xz * 0.64 + 8.3);
          float clumps = turfNoise(vTurfW.xz * 4.8 + 1.7);
          float dry = smoothstep(0.56, 0.88, patchiness * 0.62 + clumps * 0.38);
          vec3 straw = vec3(1.13, 0.97, 0.91);
          float blades = clamp((tuftDetail - 0.18) * 1.4, -0.14, 0.14);
          diffuseColor.rgb *= mix(vec3(1.0), straw, dry * turfDetailFade);
          diffuseColor.rgb *= 1.0 + turfDetailFade * (blades + (clumps - 0.5) * 0.14);
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.directSpecular *= 0.28;
        reflectedLight.indirectSpecular *= 0.32;`,
      )
  })
  return material
}

