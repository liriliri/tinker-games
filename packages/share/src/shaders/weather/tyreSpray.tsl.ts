import type * as THREE from 'three'
import { NodeMaterial, type Node } from 'three/webgpu'
import {
  Discard,
  Fn,
  If,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cos,
  dot,
  float,
  floor,
  fract,
  length,
  mat2,
  max,
  min,
  mix,
  mod,
  modelViewMatrix,
  positionLocal,
  pow,
  reference,
  select,
  sin,
  smoothstep,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface TyreSprayUniforms {
  uTime: { value: number }
  uFilm: { value: THREE.Texture | null }
}

const roadPuddleHash = Fn(([cell]: [Node<'vec2'>]) => {
  const p = fract(vec3(cell.x, cell.y, cell.x).mul(0.1031)).toVar()
  p.addAssign(dot(p, vec3(p.y, p.z, p.x).add(33.33)))
  return fract(p.x.add(p.y).mul(p.z))
})

const roadPuddleNoise = Fn(([p]: [Node<'vec2'>]) => {
  const cell = floor(p)
  const f = fract(p).toVar()
  f.assign(f.mul(f).mul(float(3.0).sub(f.mul(2.0))))
  return mix(
    mix(
      roadPuddleHash(cell),
      roadPuddleHash(cell.add(vec2(1.0, 0.0))),
      f.x,
    ),
    mix(
      roadPuddleHash(cell.add(vec2(0.0, 1.0))),
      roadPuddleHash(cell.add(vec2(1.0, 1.0))),
      f.x,
    ),
    f.y,
  )
})

const roadPuddleCoverage = Fn(([metres]: [Node<'vec2'>]) => {
  const result = float(0.0).toVar()
  const drainage = vec2(
    metres.x.mul(0.32).add(metres.y.mul(0.024)),
    metres.y.mul(0.061),
  )
  const basin = roadPuddleNoise(drainage.add(vec2(41.0, 17.0)))
  If(basin.greaterThanEqual(0.3), () => {
    const pockets = vec2(
      metres.x.mul(0.73).sub(metres.y.mul(0.087)),
      metres.x.mul(0.14).add(metres.y.mul(0.19)),
    )
    const shape = basin
      .mul(0.7)
      .add(roadPuddleNoise(pockets.add(vec2(12.7, 73.4))).mul(0.3))
    If(shape.greaterThanEqual(0.47), () => {
      const rim = roadPuddleNoise(metres.mul(vec2(1.25, 0.63)).add(22.4)).sub(
        0.5,
      )
      result.assign(smoothstep(0.54, 0.77, shape.add(rim.mul(0.12))))
    })
  })
  return result
})

export function createTyreSprayMaterial(
  uniforms: TyreSprayUniforms,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'TyreSpray'
  material.transparent = true
  material.depthWrite = false
  material.toneMapped = false

  const uTime = reference('value', 'float', uniforms.uTime)
  const sampleFilm = textureUniform(uniforms.uFilm, true)

  const aOrigin = attribute<'vec4'>('aOrigin', 'vec4')
  const aDrift = attribute<'vec4'>('aDrift', 'vec4')
  const aShape = attribute<'vec4'>('aShape', 'vec4')
  const aContact = attribute<'vec3'>('aContact', 'vec3')

  const vLocalUV = varyingProperty('vec2', 'vLocalUV')
  const vNoiseUV = varyingProperty('vec2', 'vNoiseUV')
  const vCloud = varyingProperty('vec3', 'vCloud')

  material.vertexNode = Fn(() => {
    const elapsed = uTime.sub(aOrigin.w)
    const clip = vec4(2.0, 2.0, 2.0, 1.0).toVar()
    vLocalUV.assign(vec2(0.0))
    vNoiseUV.assign(vec2(0.0))
    vCloud.assign(vec3(0.0))

    If(
      elapsed
        .greaterThanEqual(0.0)
        .and(elapsed.lessThan(aDrift.w))
        .and(aShape.z.greaterThanEqual(0.001)),
      () => {
        const a = clamp(elapsed.div(max(aDrift.w, 0.001)), 0.0, 1.0)
        const seed = aShape.w
        const pool = roadPuddleCoverage(aContact.xy)

        If(aContact.z.greaterThan(0.5), () => {
          // Ballistic sheet breaking up into drops, elongated along projected velocity.
          const jet = aOrigin.xyz.add(aDrift.xyz.mul(elapsed)).toVar()
          jet.y.subAssign(elapsed.mul(elapsed).mul(5.8))
          const eye = modelViewMatrix.mul(vec4(jet, 1.0)).toVar()
          const flow = modelViewMatrix.mul(
            vec4(aDrift.xyz.sub(vec3(0.0, elapsed.mul(11.6), 0.0)), 0.0),
          ).xy
          const flowLen = length(flow)
          const dir = flow.div(max(flowLen, 0.001))
          const across = vec2(dir.y, dir.x.negate())
          const stretch = float(1.4).add(
            min(4.0, flowLen.mul(0.16)).mul(float(1.0).sub(a)),
          )
          eye.xy.addAssign(
            across
              .mul(positionLocal.x)
              .add(dir.mul(positionLocal.y).mul(stretch))
              .mul(aShape.x)
              .mul(float(1.0).add(pool)),
          )
          vLocalUV.assign(positionLocal.xy)
          vNoiseUV.assign(vec2(0.0))
          vCloud.assign(
            vec3(
              aShape.z
                .mul(float(0.12).add(pool))
                .mul(float(1.0).sub(a))
                .mul(smoothstep(1.5, 4.0, eye.z.negate())),
              seed,
              float(-1.0),
            ),
          )
          clip.assign(cameraProjectionMatrix.mul(eye))
        }).Else(() => {
          const advect = elapsed.div(float(1.0).add(elapsed.mul(2.4)))
          const center = aOrigin.xyz.add(aDrift.xyz.mul(advect)).toVar()
          center.y.subAssign(elapsed.mul(elapsed).mul(0.55))
          const spread = float(0.87)
            .add(pool.mul(0.52))
            .mul(elapsed)
            .mul(float(1.25).add(advect.mul(0.9)))
          const radii = aShape.xy.add(vec2(spread, spread.mul(0.62)))
          const mv = modelViewMatrix.mul(vec4(center, 1.0)).toVar()
          const z = mv.z.negate()

          If(z.greaterThanEqual(0.25), () => {
            const nearFade = smoothstep(0.6, float(2.2).add(radii.x.mul(0.5)), z)
            const farFade = float(1.0).sub(smoothstep(75.0, 185.0, z))
            const alpha = aShape.z
              .mul(float(0.86).add(pool.mul(1.25)))
              .mul(nearFade)
              .mul(farFade)
              .mul(pow(max(0.0, float(1.0).sub(a)), 1.55))
              .div(float(1.0).add(spread.mul(0.85)))

            If(alpha.greaterThanEqual(0.002), () => {
              const p = positionLocal.xy
              mv.xy.addAssign(p.mul(radii))
              clip.assign(cameraProjectionMatrix.mul(mv))
              const rot = seed
                .mul(28.0)
                .add(
                  a.mul(
                    select(
                      mod(seed.mul(100.0), 2.0).greaterThan(1.0),
                      float(1.4),
                      float(-1.4),
                    ),
                  ),
                )
              const c = cos(rot)
              const s = sin(rot)
              const w = mat2(c, s, s.negate(), c).mul(p)
              vLocalUV.assign(p)
              vNoiseUV.assign(
                w
                  .mul(0.34)
                  .add(vec2(seed.mul(17.0), seed.mul(7.0)))
                  .add(vec2(0.04, 0.08).mul(a)),
              )
              vCloud.assign(vec3(alpha, seed, a))
            })
          })
        })
      },
    )

    return clip
  })()

  material.fragmentNode = Fn(() => {
    const radial = max(0.0, float(1.0).sub(dot(vLocalUV, vLocalUV)))
    If(radial.lessThanEqual(0.0).or(vCloud.x.lessThan(0.002)), () => {
      Discard()
    })
    const out = vec4(0.0).toVar()
    If(vCloud.z.lessThan(0.0), () => {
      out.assign(vec4(vec3(0.44, 0.56, 0.64), radial.mul(vCloud.x)))
    }).Else(() => {
      const n = sampleFilm(vNoiseUV).rgb
      const lobe = sampleFilm(vNoiseUV.mul(1.65).add(vec2(0.22, 0.51))).r
      const density = float(0.25)
        .add(n.r.mul(0.95))
        .add(n.g.mul(0.22))
        .add(lobe.mul(0.32))
      const weight = min(
        0.32,
        vCloud.x.mul(radial).mul(radial).mul(density).mul(0.72),
      )
      If(weight.lessThan(0.003), () => {
        Discard()
      })
      const base = vec3(0.23, 0.28, 0.32).mul(
        float(0.76)
          .add(n.r.mul(0.24))
          .add(vLocalUV.y.mul(0.11))
          .add(lobe.mul(0.095)),
      )
      out.assign(vec4(base, weight))
    })
    return out
  })()

  return material
}

export const tyreSpray = defineShader({
  ...shaders.tyreSpray,
  previewRenderers: tslRenderers,
  createMaterial: createTyreSprayMaterial,
})

export default shaders.tyreSpray
