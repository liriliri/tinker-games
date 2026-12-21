import * as T from 'three'
import { loftSolid } from '../chassis/geometry'
import { PaintedParts, tube } from '../parts'
import { GRIP_X, GRIP_Z } from '../steering/geometry'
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
function sweep(side: number, rows: Section[], n: number) {
  const rings = rows.map(([x, y, z, r, w], i) => {
    const a = rows[Math.max(i - 1, 0)],
      b = rows[Math.min(i + 1, rows.length - 1)]
    const dz = b[2] - a[2],
      dx = b[0] - a[0],
      len = Math.hypot(dx, dz)
    return Array.from({ length: n }, (_, j) => {
      const angle = (side * j * 2 * Math.PI) / n
      const offset = (r * Math.cos(angle)) / len
      return new T.Vector3(
        side * (GRIP_X + x + offset * dz),
        y + Math.sin(angle) * w,
        GRIP_Z + z - offset * dx,
      )
    })
  })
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
    parts.add(sweep(side, palm, high ? 24 : low ? 5 : 16), leather)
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
      parts.add(sweep(side, finger, high ? 12 : low ? 4 : 10), suede)
    }
    parts.add(
      sweep(
        side,
        [
          [0.011, -0.009, 0.053, 0.015, 0.025],
          [-0.006, 0.001, 0.042, 0.015, 0.021],
          [-0.018, 0.013, 0.032, 0.013, 0.016],
          [-0.026, 0.02, 0.021, 0.012, 0.014],
          [-0.03, 0.023, 0.008, 0.011, 0.012],
          [-0.029, 0.024, 0, 0.008, 0.01],
          [-0.028, 0.024, -0.004, 0.004, 0.006],
        ],
        high ? 16 : low ? 4 : 10,
      ),
      leather,
    )
    if (!high) continue
    for (const y of [-0.018, 0, 0.018]) {
      const points = [
        [0.035, y - 0.009, 0.061],
        [0.044, y - 0.004, 0.046],
        [0.042, y, 0.028],
        [0.039, y, 0.013],
        [0.038, y, 0],
      ]
      parts.add(
        tube(
          points.map(([x, h, z]) => [side * (GRIP_X + x), h, GRIP_Z + z]),
          0.0012,
          10,
          5,
        ),
        0x89909a,
      )
    }
    parts.add(
      tube(
        [
          [0.042, 0.006, 0.057],
          [0.04, 0.016, 0.043],
          [0.037, 0.026, 0.026],
          [0.036, 0.03, 0.012],
        ].map(([x, y, z]) => [side * (GRIP_X + x), y, GRIP_Z + z]),
        0.0025,
        12,
      ),
      0xf45e29,
    )
  }
  return parts.finish()
}
