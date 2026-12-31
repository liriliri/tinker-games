import type * as THREE from 'three'
import { NodeMaterial, type Node } from 'three/webgpu'
import {
  Break,
  Continue,
  Fn,
  If,
  Loop,
  abs,
  acos,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  floor,
  length,
  max,
  min,
  mix,
  positionLocal,
  pow,
  reference,
  screenCoordinate,
  select,
  sin,
  smoothstep,
  sqrt,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import { farPlaneClip } from './mountainRing.tsl'
import {
  PI,
  R_GROUND,
  hgPhase,
  luma,
  makeAtmosphereRadiance,
  raySphereFar,
  raySphereNear,
} from './atmosphericSky/atmosphere.tsl'
import { fbm3_2, fbm3_3, hash13, ign, vnoise3 } from './atmosphericSky/noise.tsl'
import { makeCloudField } from './cloudField.tsl'

export interface AtmosphericSkyUniforms {
  uSunDir: { value: THREE.Vector3 }
  uSunIrradiance: { value: number }
  uMultiScatter: { value: number }
  uHazeMulti: { value: number }
  uSkyTint: { value: THREE.Vector3 | THREE.Color }
  uMieG: { value: number }
  uTurbidity: { value: number }
  uGroundColour: { value: THREE.Vector3 | THREE.Color }
  uIntensity: { value: number }
  uMaxRadiance: { value: number }
  uViewAltitude: { value: number }

  uSunAngularRadius: { value: number }
  uSunDiscIntensity: { value: number }

  uCloudWeather: { value: THREE.Texture | null }
  uCloudNoise: { value: THREE.Data3DTexture | null }
  uCloudCoverage: { value: number }
  uCloudDensity: { value: number }
  uCloudBase: { value: number }
  uCloudThickness: { value: number }
  uCloudScale: { value: number }
  uCloudOffset: { value: THREE.Vector3 }
  uCloudAbsorption: { value: number }
  uCloudGain: { value: number }
  uCloudAmbient: { value: number }
  uCloudContrast: { value: number }
  uCloudErosion: { value: number }
  uSkyZenith: { value: THREE.Vector3 | THREE.Color }
  uSkyHorizon: { value: THREE.Vector3 | THREE.Color }

  uCirrusHeight: { value: number }
  uCirrusAmount: { value: number }
  uCirrusOpacity: { value: number }
  uCirrusGain: { value: number }

  uDitherFrame: { value: number }
  uDisableDither: { value: number }

  uNight: { value: number }
  uMoonDir: { value: THREE.Vector3 }
  uMoonIntensity: { value: number }
}

export interface SkyQualityConfig {
  atmoSteps: number
  atmoLightSteps: number
  cloudSteps: number
  cloudLightSteps: number
  cloudDsFrac: number
  cloudLodRate: number
  cloudRange: number
  cloudSkipMax: number
  fineDetail?: boolean
}

export const detailedSkyConfig: SkyQualityConfig = {
  atmoSteps: 24,
  atmoLightSteps: 8,
  cloudSteps: 216,
  cloudLightSteps: 12,
  cloudDsFrac: 0.016,
  cloudLodRate: 0.000072,
  cloudRange: 116000.0,
  cloudSkipMax: 2.2,
  fineDetail: true,
}

export const standardSkyConfig: SkyQualityConfig = {
  atmoSteps: 16,
  atmoLightSteps: 5,
  cloudSteps: 128,
  cloudLightSteps: 6,
  cloudDsFrac: 0.045,
  cloudLodRate: 0.000111,
  cloudRange: 116000.0,
  cloudSkipMax: 2.6,
  fineDetail: false,
}

export const envSkyConfig: SkyQualityConfig = {
  atmoSteps: 10,
  atmoLightSteps: 3,
  cloudSteps: 26,
  cloudLightSteps: 2,
  cloudDsFrac: 0.34,
  cloudLodRate: 0.0002,
  cloudRange: 40000.0,
  cloudSkipMax: 4.0,
  fineDetail: false,
}

const remap01 = (x: Node<'float'>, lo: Node<'float'>, hi: Node<'float'>) =>
  clamp(x.sub(lo).div(max(hi.sub(lo), 1e-4)), 0.0, 1.0)

const softCeiling = Fn(([radiance, ceiling]: [Node<'vec3'>, Node<'float'>]) => {
  const l = max(luma(radiance), 1e-5)
  const scale = float(1.0).div(
    pow(float(1.0).add(pow(l.div(ceiling), 3.0)), 0.33333),
  )
  return radiance.mul(scale)
})

const starField = Fn(([dir]: [Node<'vec3'>]) => {
  const acc = vec3(0.0).toVar()
  const g = dir.mul(260.0)
  const c = floor(g)
  Loop(8, ({ i }: { i: Node<'int'> }) => {
    const x = float(i).mod(2.0)
    const y = floor(float(i).div(2.0)).mod(2.0)
    const z = floor(float(i).div(4.0))
    const cell = c.add(vec3(x, y, z))
    const h = hash13(cell)
    If(h.greaterThanEqual(0.985), () => {
      const jitter = vec3(
        hash13(cell.add(3.1)),
        hash13(cell.add(7.7)),
        hash13(cell.add(13.3)),
      ).sub(0.5)
      const d = length(g.sub(cell.add(0.5).add(jitter.mul(0.8))))
      const mag = pow(hash13(cell.add(21.7)), 3.0)
      const tint = mix(
        vec3(0.72, 0.82, 1.0),
        vec3(1.0, 0.86, 0.68),
        hash13(cell.add(41.3)),
      )
      acc.addAssign(tint.mul(mag).mul(exp(d.mul(d).mul(-16.0))))
    })
  })
  return acc.mul(2.2)
})

/** Full volumetric atmospheric sky shading node reading `uniforms` every frame. */
export function atmosphericSkyColor(
  dirInput: Node<'vec3'>,
  uniforms: AtmosphericSkyUniforms,
  config: SkyQualityConfig = standardSkyConfig,
): Node<'vec4'> {
  const fineDetail = config.fineDetail ?? false
  const { radiance: atmosphereRadiance, sunTransmittance } =
    makeAtmosphereRadiance(config.atmoSteps, config.atmoLightSteps)
  const { sampleNoiseTex, cloudLayerBody, erodeCloudBody } = makeCloudField(
    uniforms.uCloudWeather,
    uniforms.uCloudNoise,
    fineDetail,
  )

  const uSunDir = reference('value', 'vec3', uniforms.uSunDir)
  const uSunIrradiance = reference('value', 'float', uniforms.uSunIrradiance)
  const uMultiScatter = reference('value', 'float', uniforms.uMultiScatter)
  const uHazeMulti = reference('value', 'float', uniforms.uHazeMulti)
  const uSkyTint = reference(
    'value',
    'vec3',
    uniforms.uSkyTint,
  ) as unknown as Node<'vec3'>
  const uMieG = reference('value', 'float', uniforms.uMieG)
  const uTurbidity = reference('value', 'float', uniforms.uTurbidity)
  const uGroundColour = reference(
    'value',
    'vec3',
    uniforms.uGroundColour,
  ) as unknown as Node<'vec3'>
  const uIntensity = reference('value', 'float', uniforms.uIntensity)
  const uMaxRadiance = reference('value', 'float', uniforms.uMaxRadiance)
  const uViewAltitude = reference('value', 'float', uniforms.uViewAltitude)

  const uSunAngularRadius = reference(
    'value',
    'float',
    uniforms.uSunAngularRadius,
  )
  const uSunDiscIntensity = reference(
    'value',
    'float',
    uniforms.uSunDiscIntensity,
  )

  const uCloudCoverage = reference('value', 'float', uniforms.uCloudCoverage)
  const uCloudDensity = reference('value', 'float', uniforms.uCloudDensity)
  const uCloudBase = reference('value', 'float', uniforms.uCloudBase)
  const uCloudThickness = reference('value', 'float', uniforms.uCloudThickness)
  const uCloudScale = reference('value', 'float', uniforms.uCloudScale)
  const uCloudOffset = reference('value', 'vec3', uniforms.uCloudOffset)
  const uCloudAbsorption = reference(
    'value',
    'float',
    uniforms.uCloudAbsorption,
  )
  const uCloudGain = reference('value', 'float', uniforms.uCloudGain)
  const uCloudAmbient = reference('value', 'float', uniforms.uCloudAmbient)
  const uCloudContrast = reference('value', 'float', uniforms.uCloudContrast)
  const uCloudErosion = reference('value', 'float', uniforms.uCloudErosion)
  const uSkyZenith = reference(
    'value',
    'vec3',
    uniforms.uSkyZenith,
  ) as unknown as Node<'vec3'>
  const uSkyHorizon = reference(
    'value',
    'vec3',
    uniforms.uSkyHorizon,
  ) as unknown as Node<'vec3'>

  const uCirrusHeight = reference('value', 'float', uniforms.uCirrusHeight)
  const uCirrusAmount = reference('value', 'float', uniforms.uCirrusAmount)
  const uCirrusOpacity = reference('value', 'float', uniforms.uCirrusOpacity)
  const uCirrusGain = reference('value', 'float', uniforms.uCirrusGain)

  const uDitherFrame = reference('value', 'float', uniforms.uDitherFrame)
  const uDisableDither = reference('value', 'float', uniforms.uDisableDither)

  const uNight = reference('value', 'float', uniforms.uNight)
  const uMoonDir = reference('value', 'vec3', uniforms.uMoonDir)
  const uMoonIntensity = reference('value', 'float', uniforms.uMoonIntensity)

  const cloudShape = Fn(([p]: [Node<'vec3'>]) => {
    const h = length(p).sub(R_GROUND).sub(uCloudBase).div(uCloudThickness)
    return cloudLayerBody(
      p.add(uCloudOffset).mul(uCloudScale),
      h,
      uCloudCoverage,
    )
  })

  const cloudDetail = Fn(([p, density]: [Node<'vec3'>, Node<'float'>]) => {
    const q = p.add(uCloudOffset).mul(uCloudScale)
    const distanceXZ = length(p.xz)
    const far = smoothstep(22000.0, 95000.0, distanceXZ)
    const strength = uCloudErosion
      .mul(float(0.14).add(float(0.32).mul(float(1.0).sub(density))))
      .mul(float(1.0).sub(far.mul(0.78)))
      .toVar()
    if (fineDetail) {
      const fine = float(1.0).sub(smoothstep(6000.0, 26000.0, distanceXZ))
      If(fine.greaterThan(0.0), () => {
        const detail = sampleNoiseTex(q.zxy.div(2100.0)).g
        strength.mulAssign(float(1.0).add(fine.mul(detail.sub(0.5)).mul(1.45)))
      })
    }
    return erodeCloudBody(
      q.div(5400.0).add(vec3(0.12, 0.31, 0.43)),
      density,
      strength,
    ).mul(uCloudDensity)
  })

  const cloudLightDepth = Fn(
    ([p, sun, ta, tb, jitter]: [
      Node<'vec3'>,
      Node<'vec3'>,
      Node<'vec3'>,
      Node<'vec3'>,
      Node<'float'>,
    ]) => {
      const ds = uCloudThickness.mul(0.062).toVar()
      const t = ds.mul(float(0.18).add(jitter.mul(0.82))).toVar()
      const acc = float(0.0).toVar()
      Loop(config.cloudLightSteps, ({ i }: { i: Node<'int'> }) => {
        const a = float(i)
          .mul(2.39996)
          .add(jitter.mul(Math.PI * 2))
        const off = ta
          .mul(cos(a))
          .add(tb.mul(sin(a)))
          .mul(t)
          .mul(0.33)
        const samplePos = p.add(sun.mul(t)).add(off)
        const body = cloudShape(samplePos)
        const density = body.mul(uCloudDensity).toVar()
        if (fineDetail) {
          If(float(i).lessThan(3.0).and(body.greaterThan(0.0015)), () => {
            density.assign(cloudDetail(samplePos, body))
          })
        }
        acc.addAssign(density.mul(ds))
        t.addAssign(ds)
        ds.mulAssign(1.45)
      })
      acc.addAssign(
        cloudShape(p.add(sun.mul(t.add(uCloudThickness.mul(0.9)))))
          .mul(uCloudDensity)
          .mul(uCloudThickness)
          .mul(0.85),
      )
      return acc
    },
  )

  const cirrusDensity = Fn(
    ([p, amount, wind, freq, seed]: [
      Node<'vec3'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
    ]) => {
      const q = p.add(uCloudOffset.mul(wind))
      const curl = vnoise3(q.mul(0.000035).add(seed)).sub(0.5)
      const s = vec3(
        q.x.mul(0.000022),
        float(0.0),
        q.z.mul(0.000094).add(curl.mul(0.45)),
      ).mul(freq)
      const cov = clamp(
        amount.mul(
          float(0.1).add(vnoise3(s.mul(0.55).add(41.0).add(seed)).mul(1.55)),
        ),
        0.0,
        0.95,
      )
      const band = fbm3_3(s.mul(3.4).add(vec3(3.1, 8.4, 1.7)).add(seed))
      const d = remap01(
        band,
        float(1.0).sub(cov),
        float(1.0).sub(cov.mul(0.34)),
      )
      const out = float(0.0).toVar()
      If(d.greaterThan(0.0), () => {
        const fine = fbm3_2(
          vec3(s.x.mul(7.0), float(0.0), s.z.mul(24.0))
            .add(vec3(0.0, 21.0, 0.0))
            .add(seed),
        )
        out.assign(
          remap01(d, fine.mul(0.44).mul(float(1.0).sub(d)), float(1.0)),
        )
      })
      return out
    },
  )

  const shadeCirrus = Fn(
    ([
      ro,
      rd,
      sun,
      skyL,
      ceilL,
      height,
      amount,
      opacity,
      wind,
      freq,
      seed,
    ]: [
      Node<'vec3'>,
      Node<'vec3'>,
      Node<'vec3'>,
      Node<'vec3'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
    ]) => {
      const result = vec4(0.0).toVar()
      If(
        amount
          .greaterThan(0.001)
          .and(raySphereNear(ro, rd, float(R_GROUND)).lessThanEqual(0.0)),
        () => {
          const t = raySphereFar(ro, rd, float(R_GROUND).add(height))
          If(t.greaterThan(0.0), () => {
            const p = ro.add(rd.mul(t))
            const d = cirrusDensity(p, amount, wind, freq, seed)
            If(d.greaterThan(0.002), () => {
              const slant = float(1.0).div(max(abs(rd.y), 0.055))
              const od = d.mul(opacity).mul(min(slant, 7.0))
              const alpha = float(1.0).sub(exp(od.negate())).toVar()

              const mu = dot(rd, sun)
              const ph = mix(hgPhase(mu, float(0.82)), hgPhase(mu, float(0.1)), 0.42).mul(
                4.0 * PI,
              )
              const sunT = sunTransmittance(
                ro.add(vec3(float(0.0), height, float(0.0))),
                sun,
                uTurbidity,
              )
              const S = softCeiling(
                sunT
                  .mul(uSunIrradiance)
                  .mul(uCirrusGain)
                  .mul(ph)
                  .mul(exp(od.mul(-0.8)))
                  .add(skyL.mul(0.8)),
                ceilL,
              ).toVar()

              const fade = smoothstep(55000.0, 210000.0, t)
              S.assign(mix(S, uSkyHorizon, fade))
              alpha.mulAssign(float(1.0).sub(fade.mul(0.35)))
              result.assign(vec4(S.mul(alpha), alpha))
            })
          })
        },
      )
      return result
    },
  )

  return Fn(() => {
    const dir = dirInput.normalize()
    const sun = uSunDir.normalize()
    const ro = vec3(float(0.0), float(R_GROUND).add(uViewAltitude), float(0.0))

    const skyBase = atmosphereRadiance(
      ro,
      dir,
      sun,
      float(1e9),
      uTurbidity,
      uMieG,
      uMultiScatter,
      uHazeMulti,
      uSunIrradiance,
      uGroundColour,
    )
    const viewTransmittance = sunTransmittance(ro, dir, uTurbidity)
    const sky = skyBase.toVar()

    const mu = dot(dir, sun)
    const tint = smoothstep(0.0, 0.19, dir.y).mul(smoothstep(0.05, 0.35, sun.y))
    sky.mulAssign(
      mix(vec3(1.0), uSkyTint, tint.mul(float(1.0).sub(smoothstep(0.9, 1.0, mu)))),
    )

    const cosR = cos(uSunAngularRadius)
    If(mu.greaterThan(cosR.sub(0.0004)), () => {
      const theta = acos(clamp(mu, -1.0, 1.0))
      const r = theta.div(max(uSunAngularRadius, 1e-5))
      const edge = float(1.0).sub(smoothstep(0.97, 1.02, r))
      const mr = min(r, 1.0)
      const md = sqrt(max(0.0, float(1.0).sub(mr.mul(mr))))
      const limb = vec3(1.0).sub(
        vec3(0.397, 0.503, 0.652).mul(float(1.0).sub(md)),
      )
      const discT = sunTransmittance(ro, sun, uTurbidity)
      sky.addAssign(limb.mul(edge).mul(uSunDiscIntensity).mul(discT))
    })

    If(uNight.greaterThan(0.001), () => {
      const night = starField(dir)
        .mul(smoothstep(-0.02, 0.1, dir.y))
        .toVar()
      const mm = dot(dir, uMoonDir.normalize())
      const moonR = float(0.0085)
      If(mm.greaterThan(cos(moonR).sub(0.0006)), () => {
        const rr = acos(clamp(mm, -1.0, 1.0)).div(moonR)
        night.addAssign(
          vec3(1.0, 0.97, 0.9)
            .mul(float(1.0).sub(smoothstep(0.95, 1.03, rr)))
            .mul(uMoonIntensity),
        )
      })
      night.addAssign(
        vec3(0.55, 0.62, 0.85)
          .mul(pow(max(mm, 0.0), 220.0))
          .mul(uMoonIntensity)
          .mul(0.05),
      )
      sky.addAssign(night.mul(uNight).mul(viewTransmittance))
    })

    const dither = fineDetail
      ? float(0.5)
      : mix(ign(screenCoordinate.xy, uDitherFrame), 0.5, uDisableDither)

    const ceilL = max(luma(uSkyHorizon), luma(uSkyZenith)).mul(uCloudContrast)

    const cirrusLow = shadeCirrus(
      ro,
      dir,
      sun,
      skyBase,
      ceilL,
      uCirrusHeight,
      uCirrusAmount,
      uCirrusOpacity,
      float(2.6),
      float(1.0),
      float(0.0),
    )
    const cirrusTLow = float(1.0).sub(cirrusLow.w)
    const cirrusHigh = shadeCirrus(
      ro,
      dir,
      sun,
      skyBase,
      ceilL,
      uCirrusHeight.mul(1.44),
      uCirrusAmount.mul(0.74),
      uCirrusOpacity.mul(0.62),
      float(3.9),
      float(1.5),
      float(137.0),
    )
    const cirrusT = cirrusTLow.mul(float(1.0).sub(cirrusHigh.w))
    const cirrus = cirrusLow.rgb.add(cirrusHigh.rgb.mul(cirrusTLow))
    sky.assign(sky.mul(cirrusT).add(cirrus))

    // Volumetric low clouds
    const cloudT = float(1.0).toVar()
    const cloudDist = float(1e9).toVar()
    const cloud = vec3(0.0).toVar()

    If(
      uCloudDensity
        .greaterThan(0.001)
        .and(uCloudCoverage.greaterThan(0.001))
        .and(raySphereNear(ro, dir, float(R_GROUND)).lessThanEqual(0.0)),
      () => {
        const rBase = float(R_GROUND).add(uCloudBase)
        const rTop = rBase.add(uCloudThickness)
        const tNear = max(raySphereFar(ro, dir, rBase), 0.0)
        const tFar = raySphereFar(ro, dir, rTop)
        If(tFar.greaterThan(0.0).and(tFar.greaterThan(tNear)), () => {
          const span = min(tFar.sub(tNear), config.cloudRange)
          const tEnd = tNear.add(span)
          const dsUnit = uCloudThickness.mul(config.cloudDsFrac)
          const skipScale = min(
            float(1.0).div(max(abs(dir.y), 0.06)),
            config.cloudSkipMax,
          )

          const sunT = sunTransmittance(
            ro.add(vec3(float(0.0), uCloudBase, float(0.0))),
            sun,
            uTurbidity,
          )
          const sunCol = sunT.mul(uSunIrradiance).mul(uCloudGain)

          const ta = select(
            abs(sun.y).lessThan(0.9),
            cross(sun, vec3(0.0, 1.0, 0.0)),
            vec3(1.0, 0.0, 0.0),
          ).normalize()
          const tb = cross(sun, ta)

          const ph0 = mix(
            hgPhase(mu, float(0.48)),
            hgPhase(mu, float(-0.24)),
            0.3,
          ).mul(4.0 * PI)
          const ph1 = mix(
            hgPhase(mu, float(0.48 * 0.58)),
            hgPhase(mu, float(-0.24 * 0.58)),
            0.3,
          ).mul(4.0 * PI)
          const ph2 = mix(
            hgPhase(mu, float(0.48 * 0.58 * 0.58)),
            hgPhase(mu, float(-0.24 * 0.58 * 0.58)),
            0.3,
          ).mul(4.0 * PI)
          const phase = vec3(ph0, ph1, ph2)

          const t = tNear.add(dsUnit.mul(skipScale).mul(dither)).toVar()
          const ld = float(0.0).toVar()
          const refine = float(0.0).toVar()

          Loop(config.cloudSteps, () => {
            If(cloudT.lessThan(0.008).or(t.greaterThanEqual(tEnd)), () => {
              Break()
            })
            const ds = dsUnit.mul(float(1.0).add(t.mul(config.cloudLodRate)))
            const p = ro.add(dir.mul(t))
            const dBase = cloudShape(p)

            if (fineDetail) {
              If(dBase.lessThanEqual(0.0015), () => {
                t.addAssign(ds.mul(1.35))
                Continue()
              })
            } else {
              const dsSkip = ds.mul(skipScale)
              If(dBase.lessThanEqual(0.0015), () => {
                t.addAssign(dsSkip.mul(2.2))
                refine.assign(1.0)
                Continue()
              })
              If(refine.greaterThan(0.5), () => {
                refine.assign(0.0)
                t.assign(max(tNear, t.sub(dsSkip.mul(1.3))))
                Continue()
              })
            }

            const d = cloudDetail(p, dBase)
            If(d.greaterThan(0.0015), () => {
              If(cloudDist.greaterThan(1e8), () => {
                cloudDist.assign(t)
              })
              const alt = clamp(
                length(p).sub(R_GROUND).sub(uCloudBase).div(uCloudThickness),
                0.0,
                1.0,
              )
              If(cloudT.greaterThan(0.16), () => {
                ld.assign(cloudLightDepth(p, sun, ta, tb, dither))
              })
              const tau = ld.mul(uCloudAbsorption)

              const scattering = exp(
                vec3(1.0, 0.44, 0.44 * 0.44).mul(tau.negate()),
              )
              const direct = sunCol
                .mul(dot(phase.mul(vec3(1.0, 0.56, 0.56 * 0.56)), scattering))
                .toVar()

              const powder = float(1.0).sub(exp(tau.mul(-3.4)))
              direct.mulAssign(
                mix(
                  1.0,
                  float(0.3).add(powder.mul(0.7)),
                  float(0.6).mul(clamp(mu.negate(), 0.0, 1.0)),
                ),
              )

              const skyView = float(0.3)
                .add(alt.mul(alt).mul(0.7))
                .mul(exp(tau.mul(-0.1)))
              const ambBase = mix(
                uSkyHorizon,
                uSkyZenith,
                float(0.3).add(alt.mul(0.55)),
              )
              const ambCol = mix(
                vec3(luma(ambBase)),
                ambBase,
                float(0.42).add(alt.mul(0.58)),
              )
              const ambient = ambCol
                .mul(skyView)
                .mul(uCloudAmbient)
                .add(
                  uGroundColour
                    .mul(uSunIrradiance)
                    .mul(0.038)
                    .mul(float(1.0).sub(alt))
                    .mul(float(0.4).add(max(sun.y, 0.0).mul(0.6))),
                )

              const S = softCeiling(direct.add(ambient), ceilL)
              const stepT = exp(d.mul(uCloudAbsorption).mul(ds).negate())
              cloud.addAssign(cloudT.mul(S).mul(float(1.0).sub(stepT)))
              cloudT.mulAssign(stepT)
            })
            t.addAssign(ds)
          })
        })
      },
    )

    If(cloudT.lessThan(0.999), () => {
      if (fineDetail) {
        const visibility = exp(cloudDist.negate().div(33000.0))
        sky.assign(mix(sky, sky.mul(cloudT).add(cloud), visibility))
      } else {
        const fade = float(1.0).sub(exp(cloudDist.negate().div(64000.0)))
        const hazeCol = mix(uSkyHorizon, vec3(luma(uSkyHorizon)), 0.6)
        cloud.assign(mix(cloud, hazeCol.mul(float(1.0).sub(cloudT)), fade))
        cloudT.assign(mix(cloudT, 1.0, fade.mul(0.55)))
        sky.assign(sky.mul(cloudT).add(cloud))
      }
    })

    if (fineDetail) {
      const shaftWindow = smoothstep(0.12, 0.34, uCloudCoverage)
        .mul(float(1.0).sub(smoothstep(0.86, 0.97, uCloudCoverage)))
        .mul(smoothstep(0.03, 0.18, sun.y))
      If(
        shaftWindow
          .greaterThan(0.005)
          .and(mu.greaterThan(0.12))
          .and(dir.y.greaterThan(-0.04)),
        () => {
          const maxReach = min(cloudDist, 18000.0)
          If(maxReach.greaterThan(650.0), () => {
            const litAcc = float(0.0).toVar()
            const occAcc = float(0.0).toVar()
            const targetH = uCloudBase.add(uCloudThickness.mul(0.28))
            Loop(16, ({ i }: { i: Node<'int'> }) => {
              const fs = float(i).add(0.5).div(16.0)
              const distS = mix(420.0, maxReach, fs.mul(fs))
              const airPos = ro.add(dir.mul(distS))
              const airAlt = length(airPos).sub(R_GROUND)
              const toCloud = targetH.sub(airAlt).div(max(sun.y, 0.075))
              If(toCloud.greaterThan(0.0).and(toCloud.lessThan(48000.0)), () => {
                const cBody = cloudShape(airPos.add(sun.mul(toCloud))).mul(
                  uCloudDensity,
                )
                const litRay = exp(cBody.mul(-6.2))
                const w = float(1.0).sub(fs.mul(0.45))
                litAcc.addAssign(litRay.mul(w))
                occAcc.addAssign(float(1.0).sub(litRay).mul(w))
              })
            })
            litAcc.divAssign(12.4)
            occAcc.divAssign(12.4)
            const beamContrast = clamp(
              litAcc.mul(
                smoothstep(
                  0.04,
                  0.38,
                  occAcc.add(float(1.0).sub(cloudT).mul(0.5)),
                ),
              ),
              0.0,
              1.0,
            )
            const mieShaft = hgPhase(mu, float(0.78)).mul(1.65)
            const horizonWeight = float(1.0).sub(
              smoothstep(0.02, 0.62, max(dir.y, 0.0)),
            )
            const shaftTint = sunTransmittance(
              ro.add(vec3(0.0, 600.0, 0.0)),
              sun,
              uTurbidity,
            ).mul(uSunIrradiance)
            sky.addAssign(
              shaftTint.mul(
                beamContrast
                  .mul(mieShaft)
                  .mul(shaftWindow)
                  .mul(float(0.042).add(horizonWeight.mul(0.055))),
              ),
            )
          })
        },
      )
    }

    const out = max(sky.mul(uIntensity), vec3(0.0))
    return vec4(out.div(vec3(1.0).add(out.div(uMaxRadiance))), 1.0)
  })()
}

export function createSkyMaterialsTSL(uniforms: AtmosphericSkyUniforms) {
  const dir = varying(positionLocal, 'vDir')

  const material = new NodeMaterial()
  material.name = 'AtmosphericSky'
  material.side = 1 // BackSide
  material.depthWrite = false
  material.depthTest = true
  material.fog = false
  material.toneMapped = true
  material.vertexNode = farPlaneClip(positionLocal)
  material.fragmentNode = atmosphericSkyColor(
    dir,
    uniforms,
    standardSkyConfig,
  )

  const envMaterial = new NodeMaterial()
  envMaterial.name = 'AtmosphericSkyEnv'
  envMaterial.side = 1 // BackSide
  envMaterial.depthWrite = false
  envMaterial.depthTest = false
  envMaterial.fog = false
  envMaterial.toneMapped = false
  envMaterial.vertexNode = farPlaneClip(positionLocal)
  envMaterial.fragmentNode = atmosphericSkyColor(dir, uniforms, envSkyConfig)

  return { material, envMaterial }
}
