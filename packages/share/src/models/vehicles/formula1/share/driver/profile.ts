import * as T from 'three'
import { loftSolid } from '../chassis/geometry'

export type Profile = [
  height: number,
  width: number,
  depth: number,
  center: number,
][]
export function surface(rows: Profile, segments: number) {
  const g = loftSolid(
    rows.map(([y, w, d, z]) =>
      Array.from({ length: segments }, (_, i) => {
        const a = Math.PI * (1 - (2 * i) / segments)
        return new T.Vector3(w * Math.sin(a), y, z - d * Math.cos(a))
      }),
    ),
    { closed: true },
  )
  const { position, uv } = g.attributes
  for (let i = 0; i < position.count; i++)
    uv.setY(
      i,
      (position.getY(i) - rows[0][0]) / (rows[rows.length - 1][0] - rows[0][0]),
    )
  return g
}

// Cut each corner of the section path while preserving the two ends.
export function soften<Row extends number[]>(rows: Row[]) {
  const smooth: Row[] = [rows[0]]
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      b = rows[i]
    for (const t of [0.25, 0.75])
      smooth.push(a.map((v, j) => T.MathUtils.lerp(v, b[j], t)) as Row)
  }
  smooth.push(rows[rows.length - 1])
  return smooth
}
