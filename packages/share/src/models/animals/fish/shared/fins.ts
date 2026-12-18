import * as T from 'three'
import { surface, ringSampler } from './geometry'

// Horizontal sections specify height, leading edge and trailing edge.
// The two edges curve independently so the trailing edge can hook inward.
export function sweptFin(
  rows: [number, number, number][],
  thickness: number,
  colors: [number, number, number],
  silver = 0,
) {
  const curve = new T.CatmullRomCurve3(rows.map((row) => new T.Vector3(...row)))
  const ring = ringSampler(curve)
  const navy = new T.Color(colors[0]),
    blue = new T.Color(colors[1]),
    tip = new T.Color(colors[2])
  const tint = new T.Color()
  const direction = Math.sign(rows[0][0] - rows[rows.length - 1][0])
  return surface(48, 32, (u, a) => {
    const { x: y, y: leading, z: trailing } = ring(u)
    const w = 0.5 + 0.5 * Math.cos(a)
    const breadth = Math.abs(leading - trailing)
    tint.copy(navy).lerp(blue, 0.74 * Math.sin(Math.PI * w) * (1 - 0.55 * u))
    tint.lerp(tip, silver * Math.sin(Math.PI * w) * u * u)
    return [
      T.MathUtils.lerp(trailing, leading, w),
      y,
      direction * Math.sin(a) * Math.min(thickness, breadth * 0.23),
      tint,
    ]
  })
}
