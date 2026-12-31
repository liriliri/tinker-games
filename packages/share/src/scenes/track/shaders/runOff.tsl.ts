import type * as THREE from 'three'
import type { Node } from 'three/webgpu'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  Fn,
  attribute,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  mix,
  normalMap,
  smoothstep,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
} from 'three/tsl'
import {
  fringeAmountAt,
  grassFringe,
  shoulderVariation,
} from './shoulderJoin.tsl'

export interface RunOffNodeData {
  gravelMap: THREE.Texture
  gravelNormal: THREE.Texture
  runoffTurfMap: THREE.Texture
  runoffTurfTrim: THREE.Color
  paintA: THREE.Color
  paintB: THREE.Color
  astro: THREE.Color
  gravelScale: number // asphalt worldSize / gravel worldSize
}

const GRAVEL_FINE_SCALE = 4.0
const GRAVEL_NORMAL_STRENGTH = 0.24
const GRAVEL_ROUGHNESS = 0.985
const GRAVEL_OCCLUSION = 0.81

/**
 * Port of `runOff.ts` (GLSL `onBeforeCompile`) to TSL for WebGPU.
 * Preserves gravel/sand drifting & `stoneDepth` transition, run-off paint,
 * tyre compaction ruts, fine chip pockets, gravel tint & dust, astro edge,
 * grass fringe join, and normal/roughness/AO blending.
 */
export function createRunOffNodeMaterial(
  source: THREE.MeshStandardMaterial,
  data: RunOffNodeData,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial().copy(source)
  material.userData.runoffData = data
  material.userData.wetGround = source.userData.wetGround

  const baseMap = source.map!
  const baseNormal = source.normalMap!
  const baseORM = source.roughnessMap!
  material.map = null
  material.normalMap = null
  material.roughnessMap = null
  material.aoMap = null

  const uTurfTrim = uniform(data.runoffTurfTrim)
  const uPaintA = uniform(data.paintA)
  const uPaintB = uniform(data.paintB)
  const uAstro = uniform(data.astro)

  const vBlend = varying(attribute<'vec4'>('aBlend', 'vec4'))
  const vEdge = varying(attribute<'float'>('aEdge', 'float'))
  const vSurfaceEdges = varying(attribute<'vec2'>('aSurfaceEdges', 'vec2'))
  const mapUv = uv()
  const dx = dFdx(mapUv)
  const dy = dFdy(mapUv)

  const stoneDepth = Fn(([p]: [Node<'vec2'>]) =>
    clamp(
      float(1.0).sub(texture(baseORM, p).grad(dx, dy).r).div(0.34),
      0.0,
      1.0,
    ),
  )

  const gravelUv = mapUv.mul(data.gravelScale)
  const runoffTurfUv = mapUv.mul(4.0 / 3.0)
  const metres = mapUv.mul(4.0)

  // Road overlaps the first 0.45 m; ease into the brighter, flatter apron beyond it.
  const shoulderFade = smoothstep(0.45, 0.82, vSurfaceEdges.x)
  const runoffWidth = vSurfaceEdges.x.add(vSurfaceEdges.y)
  const boundary = runoffWidth.mul(
    float(0.43).add(float(1.0).sub(vBlend.x).mul(1.28)),
  )

  // Gravel macro field (bed + pockets) via explicit level-0 / top-level taps.
  const field = vec2(
    metres.x.mul(0.8).sub(metres.y.mul(0.6)),
    metres.x.mul(0.6).add(metres.y.mul(0.8)),
  )
  const bed = texture(data.gravelMap, field.mul(0.013)).a
  const pockets = texture(
    data.gravelMap,
    metres.mul(0.083).add(bed.mul(0.014)),
  ).a
  const gravelSurface = texture(data.gravelMap, gravelUv)
  const gravelFineA = texture(
    data.gravelMap,
    gravelUv.mul(GRAVEL_FINE_SCALE),
  ).a

  const drift = shoulderVariation(metres.y.mul(0.15)).sub(0.5)
  const bank = drift
    .mul(0.85)
    .add(bed.sub(0.6).mul(0.56))
    .add(pockets.sub(0.6).mul(0.46))
  const edge = vSurfaceEdges.x
    .sub(boundary)
    .add(bank.mul(smoothstep(1.0, 5.0, runoffWidth)))
  const spread = runoffWidth.mul(0.28).min(mix(0.42, 1.05, bed))
  const deposit = smoothstep(spread.negate(), spread.add(0.001), edge)
    .mul(shoulderFade)
    .mul(smoothstep(0.18, 0.45, vBlend.x))

  const depth = stoneDepth(mapUv)
  const sandFill = deposit.add(
    deposit
      .mul(float(1.0).sub(deposit))
      .mul(4.0)
      .mul(
        depth
          .sub(0.5)
          .mul(0.62)
          .add(gravelSurface.a.sub(0.58).mul(0.44)),
      ),
  )
  const sandCover = deposit
    .greaterThan(0.0)
    .and(deposit.lessThan(1.0))
    .select(smoothstep(0.08, 0.92, sandFill), deposit)

  // Base paved apron texture (explicit gradients are WGSL-safe everywhere).
  const baseCol = texture(baseMap, mapUv).grad(dx, dy).rgb
  const baseORMsample = texture(baseORM, mapUv).grad(dx, dy)
  const baseNrm = texture(baseNormal, mapUv).grad(dx, dy).xyz
  const gravelNrm = texture(
    data.gravelNormal,
    gravelUv.mul(GRAVEL_FINE_SCALE),
  ).xyz

  // Broken tyre scuffs wander along the shoulder and fade at both joins.
  const tracks = vec2(
    vSurfaceEdges.x.add(drift.mul(0.52)).add(pockets.mul(0.05)),
    metres.y,
  )
  const wear = shoulderFade.mul(smoothstep(0.0, 0.25, vSurfaceEdges.y))
  const rut = texture(data.gravelMap, tracks.mul(vec2(0.19, 0.009))).a
  const compaction = wear
    .mul(smoothstep(0.55, 0.86, rut))
    .mul(smoothstep(0.3, 0.72, bed))

  // Run-off paint.
  const pv = vBlend.y
    .mul(float(1.0).sub(smoothstep(0.0, 0.3, sandCover)))
    .mul(0.88)
  const paint = mix(uPaintA, uPaintB, vBlend.z)
  const lumaBase = dot(baseCol, vec3(0.333))
  let col: Node<'vec3'> = mix(
    baseCol,
    paint.mul(float(0.62).add(lumaBase.mul(1.9))),
    pv,
  )

  // Sand / gravel colour.
  const grains = float(1.0)
    .add(gravelFineA.sub(0.6).mul(0.32))
    .add(gravelSurface.a.sub(0.58).mul(0.28))
  const sandColor = vec3(0.115, 0.111, 0.102).mul(grains)
  col = mix(col, sandColor, sandCover)

  // Fine chips collecting in pockets.
  const fineChips = texture(baseMap, mapUv.mul(2.35))
    .grad(dx.mul(2.35), dy.mul(2.35))
    .rgb
  const fineCover = wear
    .mul(float(1.0).sub(pv))
    .mul(smoothstep(0.5, 0.84, pockets))
  col = mix(
    col,
    fineChips,
    fineCover.mul(0.32).mul(float(1.0).sub(sandCover)),
  )

  // Gravel tint & dust variation.
  const dust = smoothstep(0.44, 0.82, bed.mul(0.55).add(pockets.mul(0.45)))
  const gravelTint = mix(
    vec3(0.89, 0.91, 0.94),
    vec3(1.09, 1.07, 1.04),
    dust,
  ).mul(float(1.0).add(pockets.sub(0.6).mul(0.2)))
  col = col.mul(mix(vec3(1.0), gravelTint, wear.mul(float(1.0).sub(pv))))

  // Compaction darkening.
  col = col.mul(float(1.0).sub(mix(0.24, 0.14, sandCover).mul(compaction)))

  // Warm dust shoulder wash.
  col = mix(
    col,
    col.mul(vec3(0.9, 0.82, 0.7)).add(vec3(0.03, 0.024, 0.014)),
    vBlend.w.mul(0.22).mul(smoothstep(0.45, 0.92, vSurfaceEdges.x)),
  )

  // Astro turf edge.
  const av = clamp(vEdge, 0.0, 1.0).mul(float(1.0).sub(sandCover))
  const pile = float(0.7).add(
    texture(data.gravelMap, mapUv.mul(vec2(8.0, 1.4))).g.mul(0.6),
  )
  const lumaAstro = dot(col, vec3(0.333))
  col = mix(
    col,
    uAstro.mul(pile).mul(float(0.55).add(lumaAstro.mul(1.5))),
    av.mul(0.9),
  )

  // Slight darkening at the road overlap join.
  col = col.mul(mix(0.94, 1.0, shoulderFade))

  // Grass fringe join (sample top-level so derivatives are WGSL-safe).
  const runoffFringe = fringeAmountAt(vSurfaceEdges.y)
  const turfSample = texture(data.runoffTurfMap, runoffTurfUv).rgb.mul(
    uTurfTrim,
  )
  const fringeEdge = grassFringe(
    metres,
    vSurfaceEdges.y.negate(),
    gravelSurface,
    turfSample,
  )
  const runoffTurf = fringeEdge.a.mul(runoffFringe)
  col = mix(col, fringeEdge.rgb, runoffFringe)

  // Roughness & AO.
  const baseRough = baseORMsample.g.mul(source.roughness)
  const rough = mix(
    mix(mix(baseRough, 1.0, 0.85), GRAVEL_ROUGHNESS, sandCover),
    0.98,
    runoffFringe,
  )
  const aoRaw = mix(baseORMsample.r, GRAVEL_OCCLUSION, sandCover)
  const ao = aoRaw.sub(1.0).mul(source.aoMapIntensity).add(1.0)

  // Normal blending (unconditional normalMap call so TBN is always initialized!).
  const reliefScale = mix(1.55, GRAVEL_NORMAL_STRENGTH, sandCover).mul(
    float(1.0).sub(compaction.mul(0.38)),
  )
  const nScale = mix(1.0, reliefScale, shoulderFade).mul(
    float(1.0).sub(runoffTurf.mul(0.7)),
  )
  const blendedNrm = mix(baseNrm, gravelNrm, sandCover)
  material.colorNode = col
  material.roughnessNode = rough
  material.aoNode = ao
  material.normalNode = normalMap(blendedNrm, vec2(nScale, nScale))

  // Keep subtle sheen consistent with original `lights_fragment_end` specular scale.
  material.envMapIntensity = 0.25

  return material
}
