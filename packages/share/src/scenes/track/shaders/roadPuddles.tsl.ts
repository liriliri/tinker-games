import type { Node } from 'three/webgpu'
import {
  Fn,
  If,
  dot,
  float,
  floor,
  fract,
  mix,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl'

export const roadPuddleHash = Fn(([cell]: [Node<'vec2'>]) => {
  const p = fract(vec3(cell.x, cell.y, cell.x).mul(0.1031)).toVar()
  p.addAssign(dot(p, vec3(p.y, p.z, p.x).add(33.33)))
  return fract(p.x.add(p.y).mul(p.z))
})

const roadPuddleNoise = Fn(([p]: [Node<'vec2'>]) => {
  const cell = floor(p)
  const f = fract(p).toVar()
  f.assign(f.mul(f).mul(float(3.0).sub(f.mul(2.0))))
  return mix(
    mix(roadPuddleHash(cell), roadPuddleHash(cell.add(vec2(1.0, 0.0))), f.x),
    mix(
      roadPuddleHash(cell.add(vec2(0.0, 1.0))),
      roadPuddleHash(cell.add(vec2(1.0, 1.0))),
      f.x,
    ),
    f.y,
  )
})

export const roadPuddleCoverage = Fn(([metres]: [Node<'vec2'>]) => {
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
