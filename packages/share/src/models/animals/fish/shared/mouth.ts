import * as T from 'three'
import { bisect, surface } from './geometry'
import type { Anatomy } from './types'

interface Mouth {
  width: number
  center: number
  opening?: number
  drop?: number
  color?: number
  interior?: number
  detail?(mouth: T.BufferGeometry, segments: number, sides: number): void
}

export function addLips(
  { model, curve, muzzle, midline }: Anatomy,
  {
    width,
    center,
    opening = 0.027,
    drop = 0,
    color = 0xf77466,
    interior = 0x491420,
    detail,
  }: Mouth,
) {
  const segments = 80,
    sides = 24
  const mouthDark = new T.Color(interior)
  const mouthLight = new T.Color(color)
  const mouthTint = new T.Color()
  const probe = new T.Vector3()
  const mouth = surface(segments, sides, (u, a) => {
    const t = 2 * u - 1
    const y =
      drop * t * t -
      center * (1 - 0.69 * t * t) +
      opening * (1 - t * t) * (0.5 * Math.cos(a) + 0.06)
    const z = t * width
    const { lo } = bisect(0.48, 1, (t) => {
      const p = curve.getPoint(t, probe)
      return (y / p.y) ** 2 + (z / p.z) ** 2 < 1
    })
    const x = muzzle(curve.getPoint(lo, probe).x, y)
    const c = mouthTint
      .copy(mouthDark)
      .lerp(mouthLight, T.MathUtils.smoothstep(-Math.cos(a), 0.45, 1))
    return [x + 0.004 + 0.004 * Math.sin(a), y + midline(x), z, c]
  })
  const lips = new T.Mesh(
    mouth,
    new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.8,
    }),
  )
  detail?.(mouth, segments, sides)
  lips.name = 'lips'
  model.add(lips)
}
