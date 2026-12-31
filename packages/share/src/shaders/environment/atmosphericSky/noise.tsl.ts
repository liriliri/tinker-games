import type { Node } from 'three/webgpu'
import { Fn, dot, float, floor, fract, mix, vec2, vec3 } from 'three/tsl'

export const hash13 = Fn(([pIn]: [Node<'vec3'>]) => {
  const p = fract(pIn.mul(0.1031)).toVar()
  p.addAssign(dot(p, vec3(p.z, p.y, p.x).add(31.32)))
  return fract(p.x.add(p.y).mul(p.z))
})

export const vnoise3 = Fn(([x]: [Node<'vec3'>]) => {
  const i = floor(x)
  const f = fract(x).toVar()
  f.assign(f.mul(f).mul(float(3.0).sub(f.mul(2.0))))
  const n000 = hash13(i)
  const n100 = hash13(i.add(vec3(1.0, 0.0, 0.0)))
  const n010 = hash13(i.add(vec3(0.0, 1.0, 0.0)))
  const n110 = hash13(i.add(vec3(1.0, 1.0, 0.0)))
  const n001 = hash13(i.add(vec3(0.0, 0.0, 1.0)))
  const n101 = hash13(i.add(vec3(1.0, 0.0, 1.0)))
  const n011 = hash13(i.add(vec3(0.0, 1.0, 1.0)))
  const n111 = hash13(i.add(vec3(1.0, 1.0, 1.0)))
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z,
  )
})

const FBM_OFFSET = vec3(11.3, 7.7, 5.1)

export const fbm3_2 = Fn(([pIn]: [Node<'vec3'>]) => {
  const p = pIn.toVar()
  const s = vnoise3(p).mul(0.5).toVar()
  p.assign(p.mul(2.17).add(FBM_OFFSET))
  s.addAssign(vnoise3(p).mul(0.25))
  return s.div(0.75)
})

export const fbm3_3 = Fn(([pIn]: [Node<'vec3'>]) => {
  const p = pIn.toVar()
  const s = vnoise3(p).mul(0.5).toVar()
  p.assign(p.mul(2.17).add(FBM_OFFSET))
  s.addAssign(vnoise3(p).mul(0.25))
  p.assign(p.mul(2.17).add(FBM_OFFSET))
  s.addAssign(vnoise3(p).mul(0.125))
  return s.div(0.875)
})

/** Interleaved gradient noise (Jimenez) offsets the ray march with little visible mottling. */
export const ign = Fn(([pix, frame]: [Node<'vec2'>, Node<'float'>]) => {
  const p = pix.add(frame.mul(5.588238))
  return fract(
    float(52.9829189).mul(fract(dot(p, vec2(0.06711056, 0.00583715)))),
  )
})
