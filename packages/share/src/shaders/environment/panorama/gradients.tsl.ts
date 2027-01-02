import type { Node } from 'three/webgpu'
import { dFdx, dFdy, fract, vec2 } from 'three/tsl'

// Wrap horizontal derivatives before choosing mip levels at the azimuth seam.
// Call before any discard so both derivatives execute in uniform control flow.
export function panoramaGradients(uv: Node<'vec2'>) {
  const wrap = (d: Node<'vec2'>) => vec2(fract(d.x.add(0.5)).sub(0.5), d.y)
  return [wrap(dFdx(uv).toVar()), wrap(dFdy(uv).toVar())] as const
}
