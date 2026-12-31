import type * as THREE from 'three'
import { NodeMaterial } from 'three/webgpu'
import {
  Discard,
  Fn,
  If,
  abs,
  attribute,
  cameraProjectionMatrix,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  dot,
  exp,
  float,
  fract,
  instanceIndex,
  inversesqrt,
  length,
  mat3,
  max,
  min,
  mix,
  positionLocal,
  reference,
  select,
  smoothstep,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface RainStreaksUniforms {
  uCentre: { value: THREE.Vector3 }
  uDrift: { value: THREE.Vector3 }
  uWind: { value: THREE.Vector3 }
  uEyeSpeed: { value: THREE.Vector3 }
  uPixel: { value: THREE.Vector2 }
  uGroundY: { value: number }
  uDensity: { value: number }
}

export function createRainStreaksMaterial(
  uniforms: RainStreaksUniforms,
  nearCount = 220,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'RainStreaks'
  material.transparent = true
  material.depthWrite = false
  material.toneMapped = false

  const aSeed = attribute<'vec4'>('aSeed', 'vec4')
  const uCentre = reference('value', 'vec3', uniforms.uCentre)
  const uDrift = reference('value', 'vec3', uniforms.uDrift)
  const uWind = reference('value', 'vec3', uniforms.uWind)
  const uEyeSpeed = reference('value', 'vec3', uniforms.uEyeSpeed)
  const uPixel = reference('value', 'vec2', uniforms.uPixel)
  const uGroundY = reference('value', 'float', uniforms.uGroundY)
  const uDensity = reference('value', 'float', uniforms.uDensity)

  const vTaper = varyingProperty('vec4', 'vTaper')

  material.vertexNode = Fn(() => {
    const nearLayer = float(instanceIndex).lessThan(float(nearCount))
    const span = select(
      nearLayer,
      vec3(4.3, 3.67, 4.55),
      vec3(28.0, 22.0, 28.0),
    )
    const mid = select(nearLayer, mix(cameraPosition, uCentre, 0.19), uCentre)
    const mass = aSeed.w.mul(aSeed.w)
    const terminal = float(4.4).add(aSeed.w.mul(4.8))
    const carry = vec3(uDrift.x, uDrift.y.mul(terminal), uDrift.z)
    const local = fract(aSeed.xyz.add(carry.sub(mid).div(span)).add(0.5)).sub(
      0.5,
    )
    const world = mid.add(span.mul(local))
    const eye = cameraViewMatrix.mul(vec4(world, 1.0)).xyz
    const depth = eye.z.negate()
    const dist = length(eye)
    const farFade = float(1.0).sub(
      smoothstep(0.407, 0.5, max(max(abs(local.x), abs(local.z)), abs(local.y))),
    )
    const heightAboveGround = world.y.sub(uGroundY)

    const speed = length(uEyeSpeed)
    const rush = clamp(speed.div(65.0), 0.0, 1.0)
    const nearZ = mix(0.26, float(1.66).add(aSeed.z.mul(0.65)), rush)

    const culled = depth
      .lessThan(0.12)
      .or(heightAboveGround.lessThan(-0.1))
      .or(dist.lessThan(nearZ))
      .or(dist.greaterThan(26.0))
      .or(farFade.lessThan(0.001))

    const fall = cameraViewMatrix
      .mul(vec4(uWind.x, terminal.negate(), uWind.z, 0.0))
      .xyz
    const sweep = cameraViewMatrix.mul(vec4(uEyeSpeed, 0.0)).xyz
    const farFocus = smoothstep(2.2, 8.8, depth)
    const exposureTime = mix(0.003, 0.01, mass)
    const shutter = exposureTime
      .mul(mix(1.0, 0.75, rush))
      .mul(float(0.83).add(float(0.34).mul(fract(aSeed.x.mul(67.91)))))
    const sweepLimit = terminal.mul(mix(1.08, 0.5, farFocus))
    const tracking = sweepLimit.mul(
      inversesqrt(sweepLimit.mul(sweepLimit).add(dot(sweep, sweep))),
    )
    const travel = fall
      .sub(sweep.mul(mix(1.0, tracking, smoothstep(0.0, 0.24, rush))))
      .mul(shutter)
      .toVar()

    // Energy-conserving angular shutter limit.
    const arc = travel.xy
      .add(eye.xy.mul(travel.z.div(max(depth, 1e-4))))
      .div(max(depth, 1e-4))
    const arcLimit = float(0.006)
      .add(mass.mul(0.011))
      .add(float(0.003).mul(float(1.0).sub(smoothstep(2.6, 7.8, depth))))
    const response = inversesqrt(
      float(1.0).add(dot(arc, arc).div(arcLimit.mul(arcLimit))),
    )
    travel.mulAssign(response)

    const a = cameraProjectionMatrix.mul(vec4(eye.sub(travel.mul(0.5)), 1.0))
    const b = cameraProjectionMatrix.mul(vec4(eye.add(travel.mul(0.5)), 1.0))
    const dir = b.xy
      .div(max(0.12, b.w))
      .sub(a.xy.div(max(0.12, a.w)))
      .mul(uPixel)
    const edge = vec2(dir.y.negate(), dir.x).mul(
      inversesqrt(float(0.0001).add(dot(dir, dir))),
    )

    // Optical sub-pixel footprint with energy conservation so drops stay delicate and filmic.
    const focal = cameraProjectionMatrix
      .mul(vec4(0.0, 1.0, 0.0, 0.0))
      .y.mul(uPixel.y)
      .mul(0.5)
    const radius = clamp(
      focal
        .mul(float(0.00028).add(mass.mul(0.00053)))
        .div(max(0.9, depth)),
      0.11,
      2.0,
    )
    const halfW = max(1.15, float(0.95).add(radius))
    const clip = mix(a, b, positionLocal.y.add(0.5)).toVar()
    const offset = positionLocal.x
      .mul(4.0)
      .mul(halfW)
      .mul(edge)
      .mul(clip.w)
      .div(uPixel)
    clip.xy.addAssign(offset)

    const shine = fract(aSeed.z.mul(507.37))
    const scatter = float(0.46)
      .add(mass.mul(0.54))
      .mul(float(0.39).add(shine.mul(0.61)))
    const volume = float(1.0)
      .sub(smoothstep(12.0, 26.0, dist))
      .mul(smoothstep(nearZ, nearZ.add(1.4), dist))
    const groundFade = smoothstep(-0.1, 0.18, heightAboveGround)
    const energy = select(nearLayer, float(0.85), float(1.0))
      .mul(uDensity)
      .mul(scatter)
      .mul(volume)
      .mul(float(0.32).add(radius))
      .div(halfW)
      .mul(
        mix(
          1.0,
          float(0.79)
            .add(response.mul(0.21))
            .mul(float(1.04).add(farFocus.mul(0.43))),
          rush,
        ),
      )

    const taper = vec4(
      positionLocal.xy.mul(2.0),
      energy.mul(groundFade).mul(farFade),
      shine,
    )
    const outOfRange = culled.or(taper.z.lessThan(0.0006))
    vTaper.assign(select(outOfRange, vec4(0.0), taper))
    return select(outOfRange, vec4(2.0, 2.0, 2.0, 1.0), clip)
  })()

  material.fragmentNode = Fn(() => {
    const side = float(1.0).sub(smoothstep(0.0, 1.0, abs(vTaper.x)))
    const lengthwise = float(1.0)
      .sub(smoothstep(0.24, 1.0, abs(vTaper.y)))
      .mul(float(0.75).add(vTaper.y.mul(0.2)))
    const alpha = min(0.32, float(1.55).mul(vTaper.z).mul(side).mul(lengthwise))
    If(alpha.lessThan(0.002), () => {
      Discard()
    })
    const hue = mix(vec3(0.47, 0.55, 0.65), vec3(0.86, 0.9, 0.92), vTaper.w)
    return vec4(hue, alpha)
  })()

  return material
}

export const rainStreaks = defineShader({
  ...shaders.rainStreaks,
  previewRenderers: tslRenderers,
  createMaterial: createRainStreaksMaterial,
})

export default shaders.rainStreaks
