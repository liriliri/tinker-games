import type * as THREE from 'three'
import { NodeMaterial, type Node } from 'three/webgpu'
import {
  Break,
  Discard,
  Fn,
  If,
  Loop,
  abs,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalize,
  positionLocal,
  pow,
  reference,
  select,
  sin,
  smoothstep,
  sqrt,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

/**
 * Uniforms the ring reads. They stay plain `{ value }` holders, so a scene
 * keeps owning them and may share them with other materials.
 */
export interface MountainRingUniforms {
  uSunDir: { value: THREE.Vector3 }
  uHorizonColor: { value: THREE.Color }
  uHazeAmount: { value: number }
  uOvercast: { value: number }
  uSeed: { value: number }
  uSnowLineOffset: { value: number }
  uElevationScale: { value: number }
  /** 1 keeps the output linear (bake into a target); 0 applies the display curve. */
  uLinearOutput: { value: number }
}

/**
 * Ridge amplitudes sum to at most 1 / (1 - 0.52). Foothills vanish above
 * relief 0.85, so the maximum is (0.21 + 0.68 / 0.48) * 640.
 */
const MAX_HEIGHT = 1050

/** `mat2(0.80, -0.60, 0.60, 0.80) * p`, written out so the column order stays visible. */
const rotate = (p: Node<'vec2'>) =>
  vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6)))

const hash21 = Fn(([p]: [Node<'vec2'>]) => {
  const q = p.mul(0.3183099).add(vec2(0.71, 0.113)).fract().mul(50.0).toVar()
  return q.x.mul(q.y).mul(q.x.add(q.y)).fract().mul(2.0).sub(1.0)
})

/** Smooth value noise returning vec3(value, dF/dx, dF/dy). */
const noised = Fn(([x]: [Node<'vec2'>]) => {
  const i = x.floor()
  const f = x.fract().toVar()
  const u = f
    .mul(f)
    .mul(f)
    .mul(f.mul(f.mul(6.0).sub(15.0)).add(10.0))
    .toVar()
  const du = f
    .mul(f)
    .mul(30.0)
    .mul(f.mul(f.sub(2.0)).add(1.0))
    .toVar()
  const a = hash21(i)
  const b = hash21(i.add(vec2(1.0, 0.0)))
  const c = hash21(i.add(vec2(0.0, 1.0)))
  const d = hash21(i.add(vec2(1.0, 1.0)))
  const k1 = b.sub(a)
  const k2 = c.sub(a)
  const k3 = a.sub(b).sub(c).add(d)
  return vec3(
    a.add(k1.mul(u.x)).add(k2.mul(u.y)).add(k3.mul(u.x).mul(u.y)),
    du.mul(vec2(k1.add(k3.mul(u.y)), k2.add(k3.mul(u.x)))),
  )
})

/** Classic Inigo Quilez ("Elevated") rotated-octave FBM with derivative erosion. */
const biomeFbm = Fn(([p]: [Node<'vec2'>]) => {
  const q = p.toVar()
  const a = float(0.0).toVar()
  const b = float(1.0).toVar()
  const d = vec2(0.0, 0.0).toVar()
  Loop(5, () => {
    const n = noised(q).toVar()
    d.addAssign(n.yz)
    a.addAssign(
      b.mul(n.x.mul(0.5).add(0.5)).div(float(1.0).add(dot(d, d).mul(0.45))),
    )
    b.mulAssign(0.5)
    q.assign(rotate(q).mul(2.0))
  })
  return a
})

/** 360-degree seamless alpine ring heightfield around the origin. */
const terrainHeight = (octaves: number) =>
  Fn(([xz, seed, elevScale]: [Node<'vec2'>, Node<'float'>, Node<'float'>]) => {
    const r = length(xz)
    // Rise smoothly from flat valley (r < 650) with a gentle forested berm
    // into the sweeping mountain ring (1100..4200).
    const ring = smoothstep(820.0, 2250.0, r)
      .mul(float(1.0).sub(smoothstep(4200.0, 6200.0, r).mul(0.25)))
      .toVar()
    const height = float(-2.0).toVar()
    const berm = smoothstep(640.0, 1080.0, r)
      .mul(
        float(0.65).add(
          noised(xz.mul(0.011).add(vec2(seed.mul(2.3), 1.9))).x.mul(0.35),
        ),
      )
      .toVar()
    height.addAssign(berm.mul(24.0).mul(elevScale))
    If(ring.greaterThan(0.001), () => {
      const p = xz
        .mul(0.00135)
        .add(vec2(seed.mul(3.17), seed.mul(7.43)))
        .toVar()
      // Gradient-warped ridges, adapted from de Carpentier's Swiss turbulence.
      // https://www.decarpentier.nl/scape-procedural-extensions
      const relief = float(0.0).toVar()
      const amplitude = float(1.0).toVar()
      Loop(octaves, () => {
        const n = noised(p).toVar()
        const ridge = float(1.0).sub(abs(n.x))
        relief.addAssign(amplitude.mul(ridge).mul(ridge))
        // Carry the broad slope into finer bands, damping detail on valley floors.
        p.assign(
          rotate(p.sub(n.yz.mul(n.x).mul(amplitude).mul(0.16)))
            .mul(2.07)
            .add(vec2(3.2, 1.7)),
        )
        amplitude.mulAssign(smoothstep(0.0, 0.72, relief).mul(0.52))
      })
      const h = float(0.21).add(relief.mul(0.68)).toVar()
      If(relief.lessThan(0.85), () => {
        const foothills = float(0.5).add(
          noised(xz.mul(0.004).add(vec2(seed, 2.4))).x.mul(0.5),
        )
        h.addAssign(
          foothills
            .mul(0.29)
            .mul(float(1.0).sub(smoothstep(0.0, 0.85, relief))),
        )
      })
      height.assign(h.mul(640.0).mul(ring).mul(elevScale))
    })
    return height
  })

const terrainHeight4 = terrainHeight(4)
const terrainHeight6 = terrainHeight(6)
const terrainHeight9 = terrainHeight(9)

const calcNormal = Fn(
  ([xz, eps, seed, elevScale]: [
    Node<'vec2'>,
    Node<'float'>,
    Node<'float'>,
    Node<'float'>,
  ]) => {
    const hL = terrainHeight9(xz.sub(vec2(eps, 0.0)), seed, elevScale)
    const hR = terrainHeight9(xz.add(vec2(eps, 0.0)), seed, elevScale)
    const hD = terrainHeight9(xz.sub(vec2(0.0, eps)), seed, elevScale)
    const hU = terrainHeight9(xz.add(vec2(0.0, eps)), seed, elevScale)
    return normalize(vec3(hL.sub(hR), eps.mul(2.0), hD.sub(hU)))
  },
)

const calcShadow = Fn(
  ([ro, rd, seed, elevScale]: [
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'float'>,
    Node<'float'>,
  ]) => {
    const res = float(1.0).toVar()
    const t = float(25.0).toVar()
    Loop(20, () => {
      const p = ro.add(rd.mul(t)).toVar()
      // The lower edge of the soft-shadow cone clears all remaining terrain.
      If(
        rd.y
          .greaterThanEqual(0.1)
          .and(
            p.y.sub(t.mul(0.1)).greaterThan(float(MAX_HEIGHT).mul(elevScale)),
          ),
        () => {
          Break()
        },
      )
      const h = terrainHeight4(p.xz, seed, elevScale)
      const diff = p.y.sub(h).toVar()
      res.assign(min(res, clamp(diff.mul(10.0).div(t), 0.0, 1.0)))
      If(res.lessThan(0.02).or(t.greaterThan(2200.0)), () => {
        Break()
      })
      t.addAssign(clamp(diff.mul(0.45), 35.0, 180.0))
    })
    return res
  },
)

/** The whole ring: rgb plus the edge fade that dissolves the top of the band. */
const shade = Fn(
  ([
    dir,
    sunDirUniform,
    horizonUniform,
    hazeUniform,
    overcastUniform,
    seed,
    snowLineOffset,
    elevationUniform,
    linearOutput,
  ]: [
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'vec3'>,
    Node<'float'>,
    Node<'float'>,
    Node<'float'>,
    Node<'float'>,
    Node<'float'>,
    Node<'float'>,
  ]) => {
    const rd = normalize(dir).toVar()
    If(rd.y.greaterThan(0.38).or(rd.y.lessThan(-0.14)), () => {
      Discard()
    })

    const sunDir = select(
      length(sunDirUniform).greaterThan(0.01),
      normalize(sunDirUniform),
      normalize(vec3(0.55, 0.36, -0.75)),
    ).toVar()
    const horizonCol = select(
      length(horizonUniform).greaterThan(0.001),
      horizonUniform,
      vec3(0.6, 0.71, 0.84),
    ).toVar()
    const hazeScale = select(
      hazeUniform.greaterThan(0.0),
      hazeUniform,
      float(1.0),
    ).toVar()
    const overcast = clamp(overcastUniform, 0.0, 1.0).toVar()
    const elevScale = select(
      elevationUniform.greaterThan(0.0),
      elevationUniform,
      float(1.0),
    ).toVar()

    // Viewer sits slightly above the valley floor looking outward at the mountain ring.
    const ro = vec3(0.0, 26.0, 0.0)

    // Sample the same horizontal radii at every elevation in a column.
    // A lower ray must hit any ridge seen by a higher ray. Adaptive strides
    // could exhaust the step budget in a valley and leave sky below a peak.
    const invHorizontal = float(1.0).div(length(rd.xz)).toVar()
    const prevT = invHorizontal.mul(800.0).toVar()
    const hitT = float(-1.0).toVar()
    Loop(301, ({ i }: { i: Node<'int'> }) => {
      const t = float(800.0).add(float(i).mul(16.0)).mul(invHorizontal).toVar()
      const p = ro.add(rd.mul(t)).toVar()
      If(p.y.greaterThan(float(MAX_HEIGHT).mul(elevScale)), () => {
        Break()
      })
      If(p.y.lessThanEqual(terrainHeight6(p.xz, seed, elevScale)), () => {
        hitT.assign(t)
        Break()
      })
      prevT.assign(t)
    })

    If(hitT.lessThan(0.0), () => {
      Discard()
    })

    // Binary refine strictly inside [prevT, hitT] using the same octave count as the march.
    const lo = prevT.toVar()
    const hi = hitT.toVar()
    Loop(10, () => {
      const mid = lo.add(hi).mul(0.5).toVar()
      const p = ro.add(rd.mul(mid)).toVar()
      If(p.y.lessThanEqual(terrainHeight6(p.xz, seed, elevScale)), () => {
        hi.assign(mid)
      }).Else(() => {
        lo.assign(mid)
      })
    })
    hitT.assign(lo.add(hi).mul(0.5))
    const pos = ro.add(rd.mul(hitT)).toVar()
    const nrm = calcNormal(
      pos.xz,
      max(1.0, hitT.mul(0.00095)),
      seed,
      elevScale,
    ).toVar()

    // Add fine crag/canopy micro-relief to the shading normal so slopes don't look smooth.
    const detailP = pos.xz
      .mul(0.022)
      .add(vec2(seed.mul(2.3), seed.mul(-1.1)))
      .toVar()
    const detailN1 = noised(detailP).toVar()
    const detailN2 = noised(
      rotate(detailP).mul(2.7).add(vec2(7.1, 3.4)),
    ).toVar()
    const bump = detailN1.yz.mul(0.65).add(detailN2.yz.mul(0.45)).toVar()
    const fineVar = clamp(
      float(0.5).add(detailN1.x.mul(0.35)).add(detailN2.x.mul(0.25)),
      0.0,
      1.0,
    ).toVar()
    nrm.assign(
      normalize(nrm.add(vec3(bump.x.mul(-0.11), 0.0, bump.y.mul(-0.11)))),
    )

    // Varied alpine biomes: mix lush forest, dry olive scrub, and bare rocky mountains.
    const slope = clamp(nrm.y, 0.0, 1.0).toVar()
    const elev = clamp(pos.y.div(elevScale.mul(420.0)), 0.0, 1.2).toVar()
    const biome = clamp(
      biomeFbm(pos.xz.mul(0.0085).add(vec2(seed.mul(1.9), 4.7))).mul(0.6),
      0.0,
      1.0,
    ).toVar()
    const macroPatch = clamp(
      noised(pos.xz.mul(0.0014).add(vec2(seed.mul(5.1), 9.3)))
        .x.mul(0.5)
        .add(
          noised(pos.xz.mul(0.0031).add(vec2(-2.7, seed.mul(2.9)))).x.mul(0.35),
        )
        .add(0.5),
      0.0,
      1.0,
    ).toVar()

    // Project onto the hillside as well as the ground to avoid stretching on cliffs.
    const face = pos.xz.add(vec2(0.41, -0.77).mul(pos.y)).toVar()
    // Blend two vertical projections around the ring, keeping crowns readable
    // even when a grazing ray sees a long stretch of ground in a single pixel.
    const band = rd.mul(1850.0).toVar()
    const side = smoothstep(0.2, 0.8, rd.x.mul(rd.x)).toVar()
    const stand = noised(face.mul(0.042)).x.toVar()
    // Use unclamped elevation so only the tallest ridges cross the snow line.
    const peakHeight = pos.y.div(elevScale.mul(640.0)).toVar()
    const snowLine = float(1.18)
      .add(snowLineOffset)
      .add(detailN1.x.mul(0.065))
      .add(detailN2.x.mul(0.045))
      .toVar()
    const snow = smoothstep(snowLine, snowLine.add(0.09), peakHeight).toVar()
    snow.mulAssign(smoothstep(0.48, 0.83, slope.add(stand.mul(0.09))))

    const crowns = mix(
      noised(rotate(band.xy).mul(0.29).add(detailN1.x)).x,
      noised(rotate(band.zy).mul(0.29).add(detailN1.x)).x,
      side,
    ).toVar()
    const grove = smoothstep(
      -0.36,
      0.44,
      stand.add(crowns.mul(0.28)).add(biome).sub(0.5),
    ).toVar()

    // Forest & dry scrub palette with natural patches; bias the low foothill
    // rim toward dense conifer/forest canopy so the valley meets a treeline.
    const deepPine = vec3(0.04, 0.11, 0.045)
    const lushForest = vec3(0.1, 0.2, 0.07)
    const oliveScrub = vec3(0.15, 0.18, 0.08)
    const dryMoss = vec3(0.18, 0.17, 0.1)
    const vegCol = mix(
      mix(deepPine, lushForest, biome),
      mix(oliveScrub, dryMoss, fineVar),
      smoothstep(0.32, 0.78, macroPatch),
    ).toVar()
    const foothillBelt = float(1.0).sub(smoothstep(0.04, 0.26, elev)).toVar()
    vegCol.assign(
      mix(vegCol, mix(deepPine, lushForest, clamp(crowns.mul(0.5).add(0.5), 0.0, 1.0)), foothillBelt.mul(0.72)),
    )
    // Subtle micro-contrast mimics dense tree canopies and gullies.
    vegCol.assign(mix(vegCol, deepPine, grove.mul(0.42)))
    vegCol.mulAssign(
      float(0.7)
        .add(fineVar.mul(0.55))
        .mul(float(1.0).add(crowns.mul(0.14)).add(stand.mul(0.16))),
    )

    // Expose rock on steep slopes and vary the tree line across the ridge.
    const slopeMask = smoothstep(
      0.42,
      0.7,
      slope.add(biome.sub(0.5).mul(0.22)).add(stand.mul(0.13)),
    ).toVar()
    const treelineNoise = biome
      .sub(0.5)
      .mul(0.24)
      .add(macroPatch.sub(0.5).mul(0.36))
      .toVar()
    const altMask = float(1.0)
      .sub(smoothstep(treelineNoise.add(0.8), treelineNoise.add(1.12), elev))
      .toVar()
    // Restrict the altitude cutoff to the summit zone.
    const summitZone = smoothstep(0.62, 0.88, elev).toVar()
    const greenMask = clamp(
      slopeMask.mul(mix(1.0, altMask, summitZone)),
      0.0,
      1.0,
    ).toVar()
    const rockCol = vec3(0.0, 0.0, 0.0).toVar()
    If(greenMask.lessThan(1.0).and(snow.lessThan(1.0)), () => {
      // Compare with the surrounding terrain to shade gullies and exposed spurs.
      const radius = hitT.mul(0.012).toVar()
      const stepXZ = vec2(radius, 0.0)
      const rim = terrainHeight6(pos.xz.add(stepXZ), seed, elevScale)
        .add(terrainHeight6(pos.xz.sub(stepXZ), seed, elevScale))
        .add(terrainHeight6(pos.xz.add(stepXZ.yx), seed, elevScale))
        .add(terrainHeight6(pos.xz.sub(stepXZ.yx), seed, elevScale))
        .mul(0.25)
        .toVar()
      const exposure = smoothstep(
        -0.22,
        0.22,
        pos.y.sub(rim).div(radius),
      ).toVar()
      const slate = vec3(0.082, 0.094, 0.11)
      const granite = mix(
        vec3(0.21, 0.215, 0.21),
        vec3(0.245, 0.218, 0.18),
        macroPatch,
      )
      rockCol.assign(mix(slate, granite, exposure))
      rockCol.mulAssign(
        float(0.78).add(fineVar.mul(0.4)).add(detailN2.x.mul(0.12)),
      )
    })
    // Crevice darkening along steep lower gullies.
    const ao = clamp(
      float(0.62).add(
        smoothstep(0.0, 0.5, fineVar).mul(slope.mul(0.6).add(0.4)).mul(0.38),
      ),
      0.45,
      1.0,
    ).toVar()
    const albedo = mix(rockCol, vegCol, greenMask).mul(ao).toVar()
    // At grazing angles a single pixel spans many metres of valley floor.
    // Reduce subpixel mottling there while retaining the hillside lighting.
    const grazing = float(1.0)
      .sub(smoothstep(0.02, 0.23, abs(dot(nrm, rd))))
      .toVar()
    const meadow = mix(deepPine, oliveScrub, crowns.mul(0.16).add(0.48)).toVar()
    albedo.assign(mix(albedo, meadow, grazing.mul(greenMask).mul(0.78)))
    // Desaturate and darken foliage under overcast / rain so distant mountains never look neon green.
    const albedoLuma = dot(albedo, vec3(0.2126, 0.7152, 0.0722)).toVar()
    albedo.assign(mix(albedo, vec3(albedoLuma.mul(0.72)), overcast.mul(0.76)))

    albedo.assign(mix(albedo, vec3(0.78, 0.84, 0.91), snow))

    // Direct sunlight + soft shadow + cool sky hemisphere fill.
    const dif = clamp(dot(nrm, sunDir), 0.0, 1.0).toVar()
    If(dif.greaterThan(0.0), () => {
      dif.mulAssign(calcShadow(pos.add(nrm.mul(4.0)), sunDir, seed, elevScale))
      dif.mulAssign(mix(1.0, 0.12, overcast))
    })
    const skyFill = clamp(nrm.y.mul(0.5).add(0.5), 0.0, 1.0).toVar()
    const bounce = clamp(float(0.5).sub(nrm.y.mul(0.5)), 0.0, 1.0).toVar()
    const skyAmb = mix(
      mix(vec3(0.32, 0.44, 0.62), horizonCol.mul(0.85), 0.35),
      horizonCol.mul(0.78),
      overcast,
    ).toVar()

    const lin = albedo
      .mul(
        vec3(2.1, 1.9, 1.65)
          .mul(dif)
          .add(skyAmb.mul(skyFill))
          .add(
            vec3(0.14, 0.12, 0.1)
              .mul(mix(1.0, 0.35, overcast))
              .mul(bounce),
          ),
      )
      .toVar()

    // Atmospheric aerial perspective fading distant ranges into the horizon haze / rain mist.
    const fog = float(1.0)
      .sub(exp(pow(hitT.mul(0.00022).mul(hazeScale), 1.35).negate()))
      .toVar()
    const heightFog = exp(max(pos.y, 0.0).mul(-0.0055))
      .mul(smoothstep(900.0, 3200.0, hitT))
      .mul(0.3)
      .mul(hazeScale)
      .toVar()
    const maxFog = mix(0.86, 0.93, overcast).toVar()
    fog.assign(clamp(fog.add(heightFog).add(overcast.mul(0.24)), 0.0, maxFog))
    const sunGlow = vec3(1.0, 0.82, 0.62)
      .mul(pow(clamp(dot(rd, sunDir), 0.0, 1.0), 8.0))
      .mul(0.25)
      .mul(float(1.0).sub(overcast))
      .toVar()
    const col = mix(lin, horizonCol.add(sunGlow), fog).toVar()

    // Convert linear to display-ready sRGB approximation when rendered standalone.
    If(linearOutput.lessThan(0.5), () => {
      col.assign(col.div(vec3(1.0, 1.0, 1.0).add(col.mul(0.45))))
      col.assign(
        pow(max(col, vec3(0.0, 0.0, 0.0)), vec3(0.4545, 0.4545, 0.4545)),
      )
    })

    const edgeFade = float(1.0)
      .sub(smoothstep(0.26, 0.36, rd.y))
      .toVar()
    return vec4(col, edgeFade)
  },
)

/** The ring's colour for a view direction, reading `uniforms` every frame. */
export function mountainRingColor(
  dir: Node<'vec3'>,
  uniforms: MountainRingUniforms,
): Node<'vec4'> {
  return shade(
    dir,
    reference('value', 'vec3', uniforms.uSunDir),
    // A colour uniform is a vec3 in the shader; only the typings keep them apart.
    reference(
      'value',
      'color',
      uniforms.uHorizonColor,
    ) as unknown as Node<'vec3'>,
    reference('value', 'float', uniforms.uHazeAmount),
    reference('value', 'float', uniforms.uOvercast),
    reference('value', 'float', uniforms.uSeed),
    reference('value', 'float', uniforms.uSnowLineOffset),
    reference('value', 'float', uniforms.uElevationScale),
    reference('value', 'float', uniforms.uLinearOutput),
  )
}

/**
 * Clip-space position that pins a direction to the far plane, the node form
 * of `gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0)).xyww`.
 */
export function farPlaneClip(dir: Node<'vec3'>): Node<'vec4'> {
  const view = cameraViewMatrix.mul(vec4(dir, 0.0)).xyz
  const clip = cameraProjectionMatrix.mul(vec4(view, 1.0))
  return vec4(clip.x, clip.y, clip.w, clip.w)
}

/**
 * The ring as a sky-dome material: geometry positions are view directions and
 * the fragment fades out above the band. Set `side` for the dome you draw.
 */
export function createMountainRingMaterial(
  uniforms: MountainRingUniforms,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'MountainRing'
  material.vertexNode = farPlaneClip(positionLocal)
  material.colorNode = mountainRingColor(
    varying(positionLocal, 'vDir'),
    uniforms,
  )
  material.transparent = true
  material.depthWrite = false
  return material
}

export const mountainRing = defineShader({
  ...shaders.mountainRing,
  previewRenderers: tslRenderers,
  createMaterial: createMountainRingMaterial,
})

export default shaders.mountainRing
