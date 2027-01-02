import type * as THREE from 'three'
import type { Node } from 'three/webgpu'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  Fn,
  If,
  abs,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  floor,
  fract,
  fwidth,
  inversesqrt,
  length,
  materialEmissive,
  max,
  min,
  mix,
  mod,
  normalMap,
  normalView,
  positionView,
  positionWorld,
  reference,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { roadPuddleCoverage, roadPuddleHash } from './roadPuddles.tsl'

export interface AsphaltRainUniforms {
  uWetness: { value: number }
  uRainTime: { value: number }
}

export interface AsphaltNodeData {
  runoffEdge: number
  runoffMap: THREE.Texture
  runoffNormal: THREE.Texture
  detail: THREE.Texture
  detailScale: number
  noiseLattice: THREE.DataTexture
  noiseLatticeTexel: number
  tint: THREE.Color
  meanAlbedo: THREE.Vector3
  repave: THREE.Vector2
}

export interface AsphaltMirrorNodes {
  ready: Node<'float'>
  projection: Node<'mat4'>
  plane: Node<'vec4'>
  texture: THREE.Texture
}

/** WGSL `smoothstep(low, high, x)` is undefined when `low >= high`. */
const smoothstepDown = (
  hi: Node<'float'> | number,
  lo: Node<'float'> | number,
  x: Node<'float'>,
) => float(1.0).sub(smoothstep(lo, hi, x))

const apexHash = Fn(([p]: [Node<'vec2'>]) =>
  fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)),
)

const apexHash2 = Fn(([p]: [Node<'vec2'>]) =>
  fract(
    sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))).mul(
      43758.5453,
    ),
  ),
)

const roadDrop = Fn(([p, time]: [Node<'vec2'>, Node<'float'>]) => {
  const result = vec3(0.0).toVar()
  const cell = floor(p)
  const seed = roadPuddleHash(cell)
  const cycle = time.mul(float(1.45).add(seed.mul(0.65))).add(seed.mul(17.0))
  const age = fract(cycle)
  const key = cell.add(mod(floor(cycle), 127.0).mul(3.71))
  const center = vec2(
    roadPuddleHash(key),
    roadPuddleHash(key.add(vec2(9.7, 9.7))),
  )
    .mul(0.38)
    .add(0.31)
  const d = fract(p).sub(center)
  const r = length(d)
  If(r.lessThanEqual(0.31), () => {
    const x = r
      .sub(age.mul(0.26))
      .div(float(0.021).add(age.mul(0.02)))
    const front = exp(x.mul(x).negate())
    const xt = x.add(2.1)
    const trail = exp(xt.mul(xt).negate())
    const fade = float(1.0)
      .sub(smoothstep(0.28, 1.0, age))
      .mul(float(1.0).sub(smoothstep(0.26, 0.31, r)))
    const slope = x.mul(front).sub(xt.mul(trail).mul(0.5)).mul(fade)
    const flash = float(1.0)
      .sub(smoothstep(0.0, 0.07, r))
      .mul(float(1.0).sub(smoothstep(0.0, 0.16, age)))
    result.assign(
      vec3(
        d.div(max(r, 0.001)).mul(slope).mul(0.065),
        flash.mul(0.115).add(front.mul(fade).mul(0.047)),
      ),
    )
  })
  return result
})

const roadRain = Fn(
  ([world, time, distanceToEye]: [
    Node<'vec2'>,
    Node<'float'>,
    Node<'float'>,
  ]) => {
    const result = vec3(0.0).toVar()
    const fade = float(1.0).sub(smoothstep(5.0, 21.0, distanceToEye))
    If(fade.greaterThan(0.0), () => {
      const drop = roadDrop(world.mul(1.55), time).toVar()
      If(distanceToEye.lessThan(12.0), () => {
        const near = float(1.0)
          .sub(smoothstep(4.0, 12.0, distanceToEye))
          .mul(0.65)
        drop.addAssign(
          roadDrop(world.mul(2.35).add(vec2(13.2, 13.2)), time.add(0.37)).mul(
            near,
          ),
        )
      })
      result.assign(drop.mul(fade))
    })
    return result
  },
)

/**
 * Port of `asphalt.ts` (GLSL `onBeforeCompile`) to TSL for WebGPU.
 * Preserves hex stochastic tiling, `asphalt-detail` (macro tone, repair
 * patches & bitumen outlines, tar snakes), world-space macro/mid/roller/crumb
 * octaves, paving joints, analytic edge-line LOD, racing-line rubber, marbles
 * & dirty shoulder, lock-up skid streaks, specular AA, runoff shoulder blend,
 * wet drainage film, puddles, animated rain ripples, and road mirror overlay.
 */
export function createAsphaltNodeMaterial(
  source: THREE.MeshStandardMaterial,
  data: AsphaltNodeData,
  rain: AsphaltRainUniforms,
  mirror?: AsphaltMirrorNodes,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial().copy(source)
  material.userData.rainUniforms = rain
  material.userData.asphaltData = data

  // Replace standard map/normal/roughness/ao sampling with custom hex-tiled nodes.
  const baseMap = source.map!
  const baseNormal = source.normalMap!
  const baseORM = source.roughnessMap!
  material.map = null
  material.normalMap = null
  material.roughnessMap = null
  material.aoMap = null

  const uRunoffEdge = uniform(data.runoffEdge)
  const uDetailScale = uniform(data.detailScale)
  const uNoiseTexel = uniform(data.noiseLatticeTexel)
  const uTint = uniform(data.tint)
  const uMeanAlbedo = uniform(data.meanAlbedo)
  const uRepave = uniform(data.repave)
  const uWetness = reference('value', 'float', rain.uWetness)
  const uRainTime = reference('value', 'float', rain.uRainTime)

  const apexNoise = Fn(([p]: [Node<'vec2'>]) => {
    const i = floor(p)
    const f = fract(p).toVar()
    f.assign(f.mul(f).mul(float(3.0).sub(f.mul(2.0))))
    const coords = i.add(f).add(0.5).mul(uNoiseTexel)
    return texture(data.noiseLattice, coords).level(float(0)).r
  })

  const apexFbm = Fn(([p]: [Node<'vec2'>]) =>
    apexNoise(p)
      .mul(0.55)
      .add(apexNoise(p.mul(2.17).add(vec2(4.7, 4.7))).mul(0.28))
      .add(apexNoise(p.mul(4.73).add(vec2(11.3, 11.3))).mul(0.17)),
  )

  const vWear = varying(attribute<'vec4'>('aWear', 'vec4'))
  const vWorld = positionWorld
  const mapUv = uv()

  // Build all asphalt surface terms once in a shared TSL function? No — TSL
  // nodes can share computed values directly when kept inside a single Fn that
  // writes to properties, or by using local nodes inside `Fn` evaluated per
  // fragment. Here we compose the surface in plain expressions with `.toVar()`
  // inside `colorNode` / `roughnessNode` / `normalNode` / `aoNode`? Wait:
  // putting a single fragment Fn with a `varying`-independent struct isn't
  // direct in TSL, so we compute the shared terms in a small helper and let
  // `setup` reuse them via node graph CSE / explicit variables? Actually, in
  // TSL we can evaluate all terms inside one `Fn` that returns `vec4` or simply
  // build a `Node` graph using `colorNode` + `roughnessNode` + `normalNode`
  // + `aoNode` — let's use `Fn` for clean local variables and pass them out via
  // `property('vec3')` / `property('float')`? Even simpler and zero-surprise:
  // use `Fn` that computes `outColor`, `outRough`, `outAO`, `outNrm`,
  // `outPuddle`, `outRain`, and assigns to `material.colorNode` etc. inside a
  // `FloatNode`? No, TSL has `var` / `const` scoping only per `Fn`.
  // The safest, cleanest TSL pattern (used by Three.js itself) is building the
  // node graph directly with `const` expressions — Three.js deduplicates every
  // node inside the fragment shader stage automatically!

  // Road-frame metres: ribbon UVs are (lat/4, s/4).
  const evalAsphalt = () => {
    const latM = mapUv.x.mul(4.0)
    const sM = mapUv.y.mul(4.0)
    const footLat = max(fwidth(latM), 1e-5)
    const footS = max(fwidth(sM), 1e-5)

    // Footprint & LOD bias to keep 13 mm chipping below Nyquist.
    const apexDwx = dFdx(vWorld.xz)
    const apexDwy = dFdy(vWorld.xz)
    const apexFmin = min(length(apexDwx), length(apexDwy))
    const apexFmax = max(length(apexDwx), length(apexDwy))
    const apexEff = max(apexFmin, apexFmax.mul(0.125))
    const apexLod = float(1.0).add(
      smoothstep(0.0065, 0.026, apexEff).mul(1.75),
    )

    const rawDx = dFdx(mapUv)
    const rawDy = dFdy(mapUv)
    const apexDx = rawDx.mul(apexLod)
    const apexDy = rawDy.mul(apexLod)

    // Hex stochastic tiling (triangular lattice, axis sign flips +-1).
    const st = mapUv.mul(0.55)
    const sk = vec2(st.x.sub(st.y.mul(0.57735027)), st.y.mul(1.15470054))
    const base = floor(sk)
    const fx = fract(sk.x)
    const fy = fract(sk.y)
    const tz = float(1.0).sub(fx).sub(fy)
    const posT = tz.greaterThan(0.0)

    const c1 = posT.select(base, base.add(vec2(1.0, 1.0)))
    const c2 = posT.select(base.add(vec2(0.0, 1.0)), base.add(vec2(1.0, 0.0)))
    const c3 = posT.select(base.add(vec2(1.0, 0.0)), base.add(vec2(0.0, 1.0)))
    const wRaw = posT.select(
      vec3(tz, fy, fx),
      vec3(tz.negate(), float(1.0).sub(fy), float(1.0).sub(fx)),
    )
    const w3 = wRaw.mul(wRaw).mul(wRaw)
    const w6 = w3.mul(w3)
    const hw = w6.div(w6.x.add(w6.y).add(w6.z).max(1e-6))

    const ho1 = apexHash2(c1)
    const ho2 = apexHash2(c2.add(vec2(7.3, 7.3)))
    const ho3 = apexHash2(c3.add(vec2(19.1, 19.1)))
    const hf1 = step(vec2(0.5), apexHash2(c1.add(vec2(41.7, 41.7))))
      .mul(2.0)
      .sub(1.0)
    const hf2 = step(vec2(0.5), apexHash2(c2.add(vec2(63.9, 63.9))))
      .mul(2.0)
      .sub(1.0)
    const hf3 = step(vec2(0.5), apexHash2(c3.add(vec2(88.1, 88.1))))
      .mul(2.0)
      .sub(1.0)

    const hu1 = mapUv.mul(hf1).add(ho1.mul(37.0))
    const hu2 = mapUv.mul(hf2).add(ho2.mul(37.0))
    const hu3 = mapUv.mul(hf3).add(ho3.mul(37.0))

    const dux1 = apexDx.mul(hf1)
    const duy1 = apexDy.mul(hf1)
    const dux2 = apexDx.mul(hf2)
    const duy2 = apexDy.mul(hf2)
    const dux3 = apexDx.mul(hf3)
    const duy3 = apexDy.mul(hf3)

    const ta = texture(baseMap, hu1).grad(dux1, duy1).rgb
    const tb = texture(baseMap, hu2).grad(dux2, duy2).rgb
    const tc = texture(baseMap, hu3).grad(dux3, duy3).rgb
    const hgain = inversesqrt(dot(hw, hw))
    const hexColor = max(
      ta
        .mul(hw.x)
        .add(tb.mul(hw.y))
        .add(tc.mul(hw.z))
        .sub(uMeanAlbedo)
        .mul(hgain)
        .add(uMeanAlbedo),
      vec3(0.0),
    )

    const na = texture(baseNormal, hu1).grad(dux1, duy1).xyz
    const nb = texture(baseNormal, hu2).grad(dux2, duy2).xyz
    const nc = texture(baseNormal, hu3).grad(dux3, duy3).xyz
    const naxy = na.xy.sub(0.5).mul(hf1)
    const nbxy = nb.xy.sub(0.5).mul(hf2)
    const ncxy = nc.xy.sub(0.5).mul(hf3)
    const hexNrm = vec3(
      naxy
        .mul(hw.x)
        .add(nbxy.mul(hw.y))
        .add(ncxy.mul(hw.z))
        .mul(hgain)
        .add(0.5),
      na.z.mul(hw.x).add(nb.z.mul(hw.y)).add(nc.z.mul(hw.z)),
    )

    const ormRG = texture(baseORM, hu1).grad(dux1, duy1).rg
    const baseAO = ormRG.r
    const baseRough = ormRG.g

    // World-space asphalt-detail mask (R = tar snakes, G = repair patches, B = macro tone).
    const detUv = vWorld.xz.mul(uDetailScale)
    const det = texture(data.detail, detUv)
    const det2 = texture(data.detail, detUv.mul(0.379).add(vec2(0.37, 0.81)))

    // Macro tone, world space.
    const macro = apexNoise(vWorld.xz.mul(0.0083))
      .mul(0.4)
      .add(apexNoise(vWorld.xz.mul(0.0261).add(vec2(13.1, 13.1))).mul(0.29))
      .add(apexNoise(vWorld.xz.mul(0.093).add(vec2(47.9, 47.9))).mul(0.19))
      .add(apexNoise(vWorld.xz.mul(0.71).add(vec2(91.3, 91.3))).mul(0.12))

    let col = hexColor
      .mul(float(0.74).add(macro.mul(0.26)))
      .mul(float(0.92).add(det.b.mul(0.11)).add(det2.b.mul(0.07)))
    let rough = baseRough
    let nrm: Node<'vec3'> = hexNrm

    // Missing mid octaves (0.20 m & 0.70 m) + anisotropic roller passes.
    const efA = float(1.0).sub(smoothstep(0.05, 0.15, apexEff))
    const efB = float(1.0).sub(smoothstep(0.018, 0.06, apexEff))
    const mid = apexNoise(vWorld.xz.mul(1.42))
      .sub(0.5)
      .mul(efA)
      .add(
        apexNoise(vWorld.xz.mul(4.85).add(vec2(21.7, 21.7)))
          .sub(0.5)
          .mul(0.55)
          .mul(efB),
      )
    const roller = apexNoise(vec2(latM.mul(0.62), sM.mul(0.035)))
      .sub(0.5)
      .mul(efA)
    col = col.mul(float(1.0).add(mid.mul(0.16)).add(roller.mul(0.08)))
    rough = clamp(rough.sub(mid.mul(0.1)).sub(roller.mul(0.04)), 0.3, 1.0)

    // Loose grit and rubber crumb (~8 cm).
    const crumbFade = float(1.0).sub(smoothstep(0.013, 0.04, apexEff))
    const crumb = apexNoise(vWorld.xz.mul(12.6).add(vec2(5.3, 5.3)))
      .sub(0.5)
      .mul(crumbFade)
    col = col.mul(float(1.0).add(crumb.mul(0.1)))
    rough = clamp(rough.add(crumb.mul(0.06)), 0.3, 1.0)

    // Age hue drift (fresh binder blue-black -> oxidised neutral grey).
    const age = clamp(macro.mul(0.75).add(det2.b.mul(0.5)), 0.0, 1.0)
    col = col.mul(
      mix(vec3(0.93, 0.98, 1.11), vec3(1.02, 1.0, 0.98), age),
    )

    // Repair patches + bitumen-filled joint outlines.
    const patchAmt = max(det.g, det2.g.mul(0.6))
    const patchAge = step(
      0.5,
      apexNoise(vWorld.xz.mul(0.019).add(vec2(27.0, 27.0))),
    )
    col = col.mul(mix(1.0, mix(0.82, 1.22, patchAge), patchAmt))
    rough = mix(rough, 1.0, patchAmt.mul(0.34))
    const patchEdge = smoothstep(0.26, 0.46, det.g).mul(
      smoothstepDown(0.74, 0.54, det.g),
    )
    col = col.mul(mix(1.0, 0.6, patchEdge))
    rough = mix(rough, 0.74, patchEdge.mul(0.8))

    // Paving joints (wandering 3.75 m screed passes, 57 m transverse, repave).
    const laneF = latM.add(1.35).div(3.75)
    const laneI = floor(laneF.add(0.5))
    const wander = apexHash(vec2(laneI, 5.0))
      .sub(0.5)
      .mul(1.1)
      .add(
        apexNoise(vec2(sM.mul(0.017), laneI.mul(3.3)))
          .sub(0.5)
          .mul(0.75),
      )
    const dLong = abs(latM.add(1.35).sub(laneI.mul(3.75)).sub(wander))
    const covLong = clamp(
      float(0.026).sub(dLong).div(footLat).add(0.5),
      0.0,
      1.0,
    ).mul(smoothstep(0.3, 0.66, apexNoise(vec2(sM.mul(0.0125), laneI.mul(7.1)))))

    const segT = floor(sM.div(57.0))
    const jitT = apexHash(vec2(segT, 17.0)).sub(0.5).mul(22.0)
    const dTrans = abs(sM.sub(segT.mul(57.0).add(28.5).add(jitT)))
    const covTrans = clamp(
      float(0.016).sub(dTrans).div(footS).add(0.5),
      0.0,
      1.0,
    )

    const inRep = step(uRepave.x, sM).mul(step(sM, uRepave.y))
    const dRep = min(abs(sM.sub(uRepave.x)), abs(sM.sub(uRepave.y)))
    const covRep = clamp(
      float(0.026).sub(dRep).div(footS).add(0.5),
      0.0,
      1.0,
    )
    col = col.mul(mix(1.0, 0.9, inRep))
    rough = mix(rough, rough.sub(0.05), inRep)

    const joint = max(max(covLong.mul(0.62), covTrans.mul(0.92)), covRep)
    col = col.mul(mix(1.0, 0.68, joint))
    rough = mix(rough, 0.8, joint.mul(0.7))

    // Edge line analytic LOD.
    const dEdge = abs(vWear.w.add(0.16))
    const covEdge = clamp(
      float(0.07).sub(dEdge).div(footLat).add(0.5),
      0.0,
      1.0,
    )
    col = mix(col, vec3(0.46, 0.455, 0.435), covEdge)
    rough = mix(rough, 0.78, covEdge)

    // Tar snakes.
    const tarGain = float(1.25).add(
      smoothstep(0.05, 0.55, apexEff).mul(2.6),
    )
    const tar = clamp(max(det.r, det2.r.mul(0.55)).mul(tarGain), 0.0, 1.0)
    col = mix(col, vec3(0.034, 0.032, 0.033), tar.mul(0.78))
    rough = mix(rough, 0.72, tar.mul(0.8))
    nrm = vec3(mix(nrm.xy, vec2(0.5), tar.mul(0.7)), nrm.z)

    // Racing line rubber (three lobes, scalloped edges, mottled, track-limited).
    // Broad rubber band and vertex shade are evaluated per pixel so the road
    // mesh only needs the 7 piecewise-linear profile columns.
    const dLine = latM.sub(vWear.z.mul(8.0))
    const dRacing = abs(dLine)
    const onSurface = smoothstepDown(0.7, -0.6, vWear.w)
    const bk = vWear.y.mul(onSurface)
    const rubCore = smoothstepDown(2.4, 0.5, dRacing)
    const rubFan = smoothstepDown(5.2, 1.2, dRacing).mul(vWear.y)
    const rub = clamp(
      rubCore.mul(0.82).add(rubFan.mul(0.85)).add(vWear.x.mul(0.55)),
      0.0,
      1.0,
    ).mul(onSurface)
    const shade = mix(1.0, 0.88, rub)
    col = col.mul(vec3(shade, shade, shade.mul(float(1.0).add(rub.mul(0.04)))))

    const lineWob = apexNoise(vec2(sM.mul(0.028), 11.0))
      .sub(0.5)
      .mul(1.7)
      .add(apexNoise(vec2(sM.mul(0.13), 27.0)).sub(0.5).mul(0.55))
    const aLine = abs(dLine.sub(lineWob))
    const lCore = smoothstepDown(1.3, 0.12, aLine)
    const lBand = smoothstepDown(3.2, 1.0, aLine)
    const lHalo = smoothstepDown(5.6, 2.6, aLine)
    const traffic = clamp(
      float(0.5).add(bk.mul(1.6)).add(rub.mul(0.55)),
      0.0,
      1.45,
    )
    const lay = clamp(
      lCore.mul(0.6).add(lBand.mul(0.28)).add(lHalo.mul(0.14)).mul(traffic),
      0.0,
      1.0,
    )
      .mul(float(0.66).add(apexFbm(vWorld.xz.mul(0.085)).mul(0.62)))
      .mul(smoothstepDown(0.55, -0.25, vWear.w))

    col = col.mul(mix(vec3(1.0), vec3(0.618, 0.621, 0.634), lay))
    const polish = lCore.mul(traffic).mul(0.62)
    rough = mix(rough, 0.44, polish)
    nrm = vec3(mix(nrm.xy, vec2(0.5), polish.mul(0.65)), nrm.z)

    // Marbles and dirty shoulder.
    const outM = vWear.w
    const marb = smoothstep(-3.6, -1.2, outM)
      .mul(smoothstepDown(0.12, -0.42, outM))
      .mul(float(1.0).sub(lay.mul(0.8)))
      .mul(float(0.45).add(apexFbm(vWorld.xz.mul(0.26)).mul(0.55)))
    const pellet = smoothstep(0.6, 0.9, apexNoise(vWorld.xz.mul(16.0)))
      .mul(marb)
      .mul(float(1.0).sub(smoothstep(0.012, 0.04, apexEff)))
    col = col
      .mul(vec3(1.0).add(vec3(0.22, 0.18, 0.08).mul(marb)))
      .mul(float(1.0).sub(pellet.mul(0.4)))
    rough = mix(rough, 1.0, marb.mul(0.85))
    const sho = smoothstep(-0.05, 0.95, outM)
    col = col.mul(mix(1.0, 0.9, sho))

    // Lock-up skid streaks in braking zones (3 candidates per 9 m cell).
    const skidFn = Fn(() => {
      const skid = float(0.0).toVar()
      const brake = bk
      If(brake.greaterThan(0.02), () => {
        const lineLat = vWear.z.mul(8.0)
        for (let k = 0; k < 3; k++) {
          const sc = sM.div(9.0).sub(k * 0.37)
          const cell = floor(sc)
          const hid = vec2(cell, k * 31.0 + 5.0)
          If(apexHash(hid).greaterThan(0.45), () => {
            const h2 = apexHash(hid.add(vec2(19.0, 19.0)))
            const h3 = apexHash(hid.add(vec2(47.0, 47.0)))
            const lat0 = lineLat.add(h2.sub(0.5).mul(5.6))
            const wob = apexNoise(vec2(sM.mul(0.5), cell)).sub(0.5).mul(0.12)
            const wdt = mix(0.075, 0.15, h3)
            const d = abs(latM.sub(lat0).sub(wob))
            const f = fract(sc)
            const along = smoothstep(0.0, 0.07, f).mul(
              smoothstepDown(0.66, 0.34, f),
            )
            skid.assign(
              max(
                skid,
                smoothstepDown(wdt.add(footLat), wdt.mul(0.3), d)
                  .mul(along)
                  .mul(float(0.5).add(h3.mul(0.5))),
              ),
            )
          })
        }
        skid.mulAssign(smoothstep(0.02, 0.3, brake))
      })
      return skid
    })
    const skid = skidFn()
    col = col.mul(mix(1.0, 0.44, skid))
    rough = mix(rough, 0.68, skid.mul(0.85))
    nrm = vec3(mix(nrm.xy, vec2(0.5), skid.mul(0.5)), nrm.z)

    // Specular anti-aliasing.
    const footprintRoughness = clamp(
      length(fwidth(vWorld.xz)).mul(1.6),
      0.0,
      0.32,
    )
    rough = clamp(rough.add(footprintRoughness), 0.0, 1.0)

    // Wet asphalt drainage film, puddles, animated rain ripples.
    const edgeDrain = smoothstep(1.8, 6.2, abs(latM))
    const streak = apexFbm(vec2(latM.mul(0.52), sM.mul(0.028)))
      .mul(0.65)
      .add(
        apexNoise(vec2(latM.mul(1.15), sM.mul(0.095)).add(vec2(13.7, 13.7))).mul(
          0.35,
        ),
      )
    const film = clamp(
      streak
        .mul(0.72)
        .add(edgeDrain.mul(0.38))
        .add(det.b.sub(0.5).mul(0.16))
        .sub(lCore.mul(0.24)),
      0.0,
      1.0,
    )
    const wetActive = uWetness.greaterThan(0.001)
    const dampness = wetActive.select(
      uWetness.mul(mix(0.42, 1.0, smoothstep(0.19, 0.69, film))),
      float(0.0),
    )
    const puddle = wetActive.select(
      uWetness.mul(roadPuddleCoverage(vec2(latM, sM))),
      float(0.0),
    )

    col = col.mul(mix(vec3(1.0), vec3(0.65, 0.69, 0.73), dampness))
    const dampRough = clamp(
      float(0.41).add(rough.sub(0.45).mul(0.5)),
      0.32,
      0.68,
    )
    const puddleRough = float(0.245).add(footprintRoughness.mul(0.6))
    rough = mix(mix(rough, dampRough, dampness), puddleRough, puddle)
    nrm = vec3(
      mix(nrm.xy, vec2(0.5), mix(dampness.mul(0.18), 0.94, puddle)),
      nrm.z,
    )

    const camDist = length(vWorld.sub(cameraPosition))
    const detailFade = float(1.0).sub(smoothstep(14.0, 46.0, camDist))
    const rainDrop = wetActive.select(
      roadRain(vWorld.xz, uRainTime, camDist).mul(
        mix(dampness.mul(0.22), 1.0, puddle),
      ),
      vec3(0.0),
    )
    rough = clamp(
      rough.add(float(1.0).sub(detailFade).mul(0.07).mul(dampness)),
      0.11,
      1.0,
    )

    col = col.mul(uTint)

    // Runoff shoulder blend at outer road edge (explicit gradients are WGSL-safe).
    const inset = uRunoffEdge.sub(abs(latM))
    const aggregate = texture(data.runoffMap, mapUv).grad(rawDx, rawDy).rgb
    const relief = texture(data.runoffNormal, mapUv).grad(rawDx, rawDy).xyz
    const reach = float(0.09).add(
      apexNoise(vec2(latM, sM).mul(6.0)).mul(0.13),
    )
    const baseBlend = float(1.0).sub(smoothstep(0.0, reach, inset))
    const rawBlend = clamp(
      baseBlend.add(
        relief.x.sub(0.5).mul(3.0).mul(baseBlend).mul(float(1.0).sub(baseBlend)),
      ),
      0.0,
      1.0,
    )
    const blend = inset.lessThan(0.22).select(rawBlend, float(0.0))
    col = mix(col, aggregate, blend)
    nrm = mix(nrm, relief, blend)
    rough = mix(rough, 1.0, blend)

    // Ambient occlusion from ORM, softened inside puddles.
    const ao = mix(
      baseAO.sub(1.0).mul(source.aoMapIntensity).add(1.0),
      1.0,
      puddle.mul(0.35),
    )

    return { col, rough, nrm, ao, puddle, rainDrop }
  }

  const surf = evalAsphalt()

  material.colorNode = surf.col
  material.roughnessNode = surf.rough.mul(source.roughness)
  material.aoNode = surf.ao

  const nScale = vec2(source.normalScale.x, source.normalScale.y)
  const perturbed = normalMap(surf.nrm, nScale) as unknown as Node<'vec3'>
  const rainPerturb = cameraViewMatrix.mul(
    vec4(surf.rainDrop.x, 0.0, surf.rainDrop.y, 0.0),
  ).xyz
  material.normalNode = perturbed.add(rainPerturb).normalize()

  // Road mirror reflection (optional — omitted in standalone preview) + rain splash glint.
  const splash = vec3(0.78, 0.9, 1.0).mul(surf.rainDrop.z)
  if (mirror) {
    const p = vec4(positionView, 1.0)
    const clip = mirror.projection.mul(p)
    const coord = clip.xy.div(clip.w.max(0.001)).mul(0.5).add(0.5)
    const within = coord.x
      .smoothstep(0.0, 0.035)
      .mul(coord.y.smoothstep(0.0, 0.035))
      .mul(coord.x.oneMinus().smoothstep(0.0, 0.035))
      .mul(coord.y.oneMinus().smoothstep(0.0, 0.035))
    const contact = mirror.plane
      .dot(p)
      .abs()
      .smoothstep(0.05, 0.55)
      .oneMinus()
    const fresnel = float(1.0)
      .sub(positionView.normalize().negate().dot(normalView).saturate())
      .pow(4.0)
    const strength = surf.puddle.mul(0.2).add(uWetness.mul(0.035)).mul(fresnel)
    const reflections = texture(
      mirror.texture,
      coord.flipY(),
      mix(3.5, 1.2, surf.puddle),
    )
    material.emissiveNode = materialEmissive
      .add(splash)
      .add(
        reflections.rgb
          .mul(strength)
          .mul(within)
          .mul(contact)
          .mul(mirror.ready)
          .mul(clip.w.greaterThan(0.0).select(1.0, 0.0)),
      )
  } else {
    const baseEmissive = materialEmissive.add(splash)
    material.emissiveNode = baseEmissive
    material.userData.asphaltBaseEmissive = baseEmissive
  }

  return material
}
