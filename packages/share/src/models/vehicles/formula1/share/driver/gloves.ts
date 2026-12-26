import * as T from 'three'
import { loft } from '../../../../../lib/models/geometry'
import { loftSolid, metricUV } from '../chassis/geometry'
import { PaintedParts, tube } from '../parts'
import { GRIP_X, GRIP_Z } from '../steering/geometry'
import { soften } from './profile'
import type { DetailLevel } from '../types'

const leather = 0x263242
const suede = 0x374352

export function wristPoint(side: number) {
  return new T.Vector3(side * (GRIP_X + 0.022), -0.021, GRIP_Z + 0.078)
}

// Sections run from the cuff over the knuckles, then curl around the grip.
type Section = [
  x: number,
  y: number,
  z: number,
  thickness: number,
  width: number,
]
function sectionPoint(
  side: number,
  rows: Section[],
  i: number,
  angle: number,
  lift = 0,
): T.Vector3 {
  const [x, y, z, thickness, width] = rows[i]
  const a = rows[Math.max(i - 1, 0)]
  const b = rows[Math.min(i + 1, rows.length - 1)]
  const dz = b[2] - a[2]
  const dx = b[0] - a[0]
  const offset = ((thickness + lift) * Math.cos(angle)) / Math.hypot(dx, dz)
  return new T.Vector3(
    side * (GRIP_X + x + offset * dz),
    y + Math.sin(angle) * width,
    GRIP_Z + z - offset * dx,
  )
}

function sweep(side: number, rows: Section[], n: number) {
  const rings = rows.map((_, i) =>
    Array.from({ length: n }, (_, j) =>
      sectionPoint(side, rows, i, (side * j * 2 * Math.PI) / n),
    ),
  )
  return loftSolid(rings, { closed: true })
}

export function gloves(detail: DetailLevel) {
  const high = detail === 'high'
  const low = detail === 'low'
  const parts = new PaintedParts()
  for (const side of [-1, 1]) {
    const wrist = wristPoint(side)
    const palm: Section[] = [
      [Math.abs(wrist.x) - GRIP_X, wrist.y, wrist.z - GRIP_Z, 0.029, 0.03],
      [0.021, -0.014, 0.063, 0.029, 0.033],
      [0.02, -0.007, 0.045, 0.026, 0.038],
      [0.022, -0.002, 0.032, 0.021, 0.041],
      [0.027, 0, 0.02, 0.014, 0.041],
      [0.029, 0, 0.009, 0.011, 0.039],
      [0.029, 0, 0, 0.009, 0.035],
    ]
    const palmRows = high ? soften(palm) : palm
    // Continue the palm loft around the pivot. The rounded end stays
    // inside the cuff on the compressed side of a bent wrist.
    const heel: Section[] = []
    if (high) {
      for (let i = 6; i > 0; i--) {
        const angle = (i * Math.PI) / 14
        const depth = 0.028 * Math.sin(angle)
        heel.push([
          palm[0][0] + depth * 0.067,
          wrist.y,
          palm[0][2] + depth,
          0.029 * Math.cos(angle),
          0.03 * Math.cos(angle),
        ])
      }
    }
    parts.add(
      sweep(side, [...heel, ...palmRows], high ? 28 : low ? 5 : 16),
      leather,
    )
    const count = high ? 4 : 1
    for (let i = 0; i < count; i++) {
      const y = high ? 0.028 - i * 0.018 : 0
      const w = high ? [0.0095, 0.0101, 0.0096, 0.0088][i] : 0.036
      const shift = high ? [0, 0.003, 0.003, 0.005][i] : 0
      const finger: Section[] = [
        [0.027, y, 0.02, 0.011, w],
        [0.029, y, 0.007, 0.011, w],
        [0.028, y, -0.004, 0.01, w],
        [0.024, y, -0.015, 0.01, w],
        [0.013, y, -0.023, 0.009, w],
        [0, y, -0.027, 0.009, w * 0.96],
        [-0.012, y, -0.024, 0.008, w * 0.9],
        [-0.021, y, -0.016 - shift, 0.008, w * 0.86],
        [-0.024, y, -0.009 - shift, 0.007, w * 0.77],
        [-0.024, y, -0.005 - shift, 0.003, w * 0.4],
      ]
      if (high) {
        // Shorter little finger and progressively lower knuckles.
        for (const row of finger) {
          row[1] -= i * 0.0008
          row[2] += [0, -0.002, 0.0005, 0.004][i]
          if (i === 3) row[3] *= 0.91
        }
        const rows = soften(finger)
        parts.add(sweep(side, rows, 16), suede)
        const ridge = rows
          .slice(2, 15)
          .map((_, k) =>
            sectionPoint(side, rows, k + 2, Math.PI - 0.6, 0.0001).toArray(),
          )
        parts.add(tube(ridge, 0.00075, 14, 5), 0x171e29)
        for (const k of [6, 11]) {
          const fold = Array.from({ length: 7 }, (_, j) =>
            sectionPoint(
              side,
              rows,
              k,
              Math.PI + (j - 3) * 0.29,
              -0.0002,
            ).toArray(),
          )
          parts.add(tube(fold, 0.00065, 7, 5), 0x222b39)
        }
      } else parts.add(sweep(side, finger, low ? 4 : 10), suede)
    }
    const thumb: Section[] = [
      [0.011, -0.009, 0.053, 0.015, 0.025],
      [-0.006, 0.001, 0.042, 0.015, 0.021],
      [-0.018, 0.013, 0.032, 0.013, 0.016],
      [-0.026, 0.02, 0.021, 0.012, 0.014],
      [-0.03, 0.023, 0.008, 0.011, 0.012],
      [-0.029, 0.024, 0, 0.008, 0.01],
      [-0.028, 0.024, -0.004, 0.004, 0.006],
    ]
    const thumbRows = high ? soften(thumb) : thumb
    parts.add(sweep(side, thumbRows, high ? 20 : low ? 4 : 10), leather)
    if (!high) continue
    // Raised back-of-hand panel with a bound edge. The palm and thumb
    // seams use the same sections as the underlying leather.
    const panel = palmRows.slice(2, -5).map((_, k, rows) => {
      const t = k / (rows.length - 1)
      const arc = 0.62 + 0.37 * Math.sin(t * Math.PI)
      return Array.from({ length: 15 }, (_, j) => {
        const across = j / 7 - 1
        return sectionPoint(
          side,
          palmRows,
          k + 2,
          side * (Math.PI + across * arc),
          0.00065 + 0.00135 * Math.sin(t * Math.PI) * (1 - across * across),
        )
      })
    })
    parts.add(loft(panel), 0x3b485a)
    const outline = [
      ...panel.map((row) => row[0]),
      ...panel[panel.length - 1].slice(1, -1),
      ...panel.map((row) => row[14]).reverse(),
    ]
    parts.add(
      tube(
        outline.map((p) => p.toArray()),
        0.0008,
        40,
        6,
      ),
      0xc8572e,
    )
    // The index and thumb web carries a contrasting suede reinforcement.
    const web = thumbRows.slice(2, -3).map((_, k, rows) =>
      Array.from({ length: 9 }, (_, j) => {
        const w = Math.sin((Math.PI * k) / (rows.length - 1))
        const across = j / 4 - 1
        return sectionPoint(
          side,
          thumbRows,
          k + 2,
          0.62 + side * across * (0.04 + 0.53 * Math.sqrt(w)),
          0.00035 + 0.0006 * w * (1 - across * across),
        )
      }),
    )
    parts.add(loft(web), 0x303d50)
    const seam = thumbRows
      .slice(1, -2)
      .map((_, k) =>
        sectionPoint(side, thumbRows, k + 1, 1.28, 0.0004).toArray(),
      )
    parts.add(tube(seam, 0.00065, 18, 6), 0x536171)
  }
  const geometry = parts.finish()
  return high ? metricUV(geometry, 0.09, 0.09) : geometry
}
