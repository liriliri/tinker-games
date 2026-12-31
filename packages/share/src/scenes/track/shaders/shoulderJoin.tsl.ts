import type { Node } from 'three/webgpu'
import {
  Fn,
  dot,
  float,
  floor,
  fract,
  mix,
  sin,
  smoothstep,
  vec3,
  vec4,
} from 'three/tsl'

export const shoulderHash = Fn(([cell]: [Node<'float'>]) =>
  fract(sin(cell.mul(19.19).add(32.7)).mul(4831.27)),
)

export const shoulderVariation = Fn(([along]: [Node<'float'>]) => {
  const cell = floor(along)
  const f = fract(along)
  return mix(
    shoulderHash(cell),
    shoulderHash(cell.add(1.0)),
    f.mul(f).mul(float(3.0).sub(f.mul(2.0))),
  )
})

/** Use the same signed distance and texture coordinates on both meshes. */
export const fringeAmountAt = Fn(([distanceM]: [Node<'float'>]) =>
  float(1.0).sub(smoothstep(0.015, 0.11, distanceM)),
)

export const grassFringe = Fn(
  ([metres, vergeDistance, gravel, grass]: [
    Node<'vec2'>,
    Node<'float'>,
    Node<'vec4'>,
    Node<'vec3'>,
  ]) => {
    const patches = shoulderVariation(metres.y.mul(0.73).add(32.0))
    const clumps = shoulderVariation(metres.y.mul(6.2).add(metres.x.mul(2.4)))
    const edge = vergeDistance
      .add(patches.sub(0.5).mul(0.105))
      .add(clumps.sub(0.5).mul(0.064))
      .add(float(0.58).sub(gravel.a).mul(0.09))
    const cover = smoothstep(-0.052, 0.052, edge)
    // Keep the aggregate visible between clumps without a continuous soil stripe.
    const luma = dot(gravel.rgb, vec3(0.21, 0.72, 0.07))
    const stones = mix(vec3(luma), gravel.rgb, 0.25).mul(0.25)
    const turf = mix(vec3(0.043, 0.055, 0.033), grass, 0.48)
    return vec4(mix(stones, turf, cover), cover)
  },
)
