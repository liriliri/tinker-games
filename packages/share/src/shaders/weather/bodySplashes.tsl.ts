import { NodeMaterial } from 'three/webgpu'
import {
  Discard,
  Fn,
  If,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cos,
  float,
  floor,
  fract,
  instanceIndex,
  length,
  max,
  mix,
  mod,
  modelViewMatrix,
  positionLocal,
  reference,
  select,
  sin,
  smoothstep,
  step,
  uv,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface BodySplashesUniforms {
  time: { value: number }
  speed: { value: number }
  height: { value: number }
}

/**
 * Instanced-quad body splash droplets & impact rings for WebGPU and WebGL 2.
 * Geometry should be an `InstancedBufferGeometry` from a unit `PlaneGeometry(1, 1)`
 * with an instanced `aOrigin` (vec3) attribute.
 */
export function createBodySplashesMaterial(
  uniforms: BodySplashesUniforms,
  particles = 5,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'BodySplashes'
  material.transparent = true
  material.depthWrite = false
  material.toneMapped = false
  material.side = 2 // DoubleSide

  const aOrigin = attribute<'vec3'>('aOrigin', 'vec3')
  const uTime = reference('value', 'float', uniforms.time)
  const uSpeed = reference('value', 'float', uniforms.speed)
  const uHeight = reference('value', 'float', uniforms.height)

  const vUv = varying(uv(), 'vUv')
  const vOpacity = varyingProperty('float', 'opacity')
  const vRing = varyingProperty('float', 'ring')

  material.vertexNode = Fn(() => {
    const vid = float(instanceIndex)
    const count = float(particles)
    const site = floor(vid.div(count))
    const part = mod(vid, count)

    const seed = fract(sin(site.mul(43.71).add(1.0)).mul(3421.47))
    const period = mix(0.53, 1.7, seed)
    const clock = uTime.add(period.mul(fract(site.mul(0.618))))
    const t = mod(clock, period).sub(0.045)
    const angle = seed
      .mul(6.28)
      .add(part.mul(2.09))
      .add(floor(clock.div(period)))

    const p = aOrigin.toVar()
    const radius = float(0.0022).toVar()
    const ring = float(0.0).toVar()
    const opacity = float(0.0).toVar()

    If(part.lessThan(0.5).and(t.lessThan(0.0)), () => {
      p.addAssign(vec3(0.0, -7.5, uSpeed.mul(0.48)).mul(t))
      opacity.assign(float(0.32).mul(smoothstep(-0.045, -0.01, t)))
    })
      .ElseIf(
        part
          .greaterThanEqual(0.5)
          .and(part.lessThan(1.5))
          .and(t.greaterThanEqual(0.0))
          .and(t.lessThan(0.045)),
        () => {
          const age = t.div(0.045)
          radius.assign(float(0.003).add(age.mul(0.007)))
          p.y.addAssign(0.001)
          ring.assign(1.0)
          opacity.assign(float(0.55).mul(float(1.0).sub(age)))
        },
      )
      .ElseIf(
        part
          .greaterThanEqual(1.5)
          .and(t.greaterThanEqual(0.0))
          .and(t.lessThan(0.12)),
        () => {
          const lift = float(0.58).add(float(0.43).mul(fract(angle.mul(4.8))))
          p.y.addAssign(t.mul(lift.sub(t.mul(4.905))))
          p.x.addAssign(t.mul(float(0.19).mul(cos(angle))))
          p.z.addAssign(
            t.mul(float(0.2).mul(sin(angle)).add(uSpeed.mul(t).mul(0.12))),
          )
          opacity.assign(
            float(0.82)
              .mul(float(1.0).sub(smoothstep(0.034, 0.12, t)))
              .mul(step(aOrigin.y, p.y)),
          )
          radius.mulAssign(0.82)
        },
      )

    vOpacity.assign(opacity)
    vRing.assign(ring)

    const clip = cameraProjectionMatrix
      .mul(modelViewMatrix.mul(vec4(p, 1.0)))
      .toVar()
    const projY = cameraProjectionMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).y
    const sizePx = clamp(
      radius.mul(uHeight).mul(projY).div(max(clip.w, 0.1)),
      3.5,
      21.0,
    )
    // Expand the unit quad [-0.5, 0.5] in clip space using pixel height.
    const halfSizeNdc = vec2(
      sizePx.div(max(uHeight.mul(1.777), 1.0)),
      sizePx.div(max(uHeight, 1.0)),
    )
    clip.xy.addAssign(positionLocal.xy.mul(halfSizeNdc).mul(2.0).mul(clip.w))

    return select(opacity.greaterThan(0.0), clip, vec4(2.0, 2.0, 2.0, 1.0))
  })()

  material.fragmentNode = Fn(() => {
    const q = vUv.mul(2.0).sub(1.0).toVar()
    q.y.mulAssign(float(1.0).add(vRing.mul(1.7)))
    const d = length(q)
    const alpha = float(1.0)
      .sub(smoothstep(0.38, 1.0, d))
      .mul(mix(1.0, smoothstep(0.2, 0.6, d), vRing))
      .mul(vOpacity)
    If(alpha.lessThan(0.002), () => {
      Discard()
    })
    return vec4(1.25, 1.42, 1.58, alpha)
  })()

  return material
}

export const bodySplashes = defineShader({
  ...shaders.bodySplashes,
  previewRenderers: tslRenderers,
  createMaterial: createBodySplashesMaterial,
})

export default shaders.bodySplashes
