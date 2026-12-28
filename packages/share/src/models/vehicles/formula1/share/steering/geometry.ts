import type { DetailLevel } from '../types'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { PaintedParts, tube } from '../parts'
import { metricUV } from '../chassis/geometry'

export const WHEEL_CENTER = new T.Vector3(0, 0.551, -0.566)
export const WHEEL_TILT = -0.32
export const STEERING_WHEEL_SCALE = 0.94
export const HUB_Z = -0.071
export const GRIP_X = 0.131
export const GRIP_Z = 0.014
const black = 0x161921,
  silver = 0x929aa6

// Centre, mounting depth and left/right cap markings.
export const switches = [
  [0.112, 0.061, 0.022, 'PIT', 'OT'],
  [0.091, 0.061, 0.022, 'N', 'DRS'],
  [0.076, 0.037, 0.015, 'R', 'OK'],
  [0.076, 0.012, 0.015, '−', '+'],
  [0.066, -0.027, 0.015, 'BB−', 'BB+'],
] as const

export function steeringAngle(turn: number) {
  return -turn * 1.55
}

function plate(
  points: number[][],
  depth: number,
  bevel: number,
  bevelSegments = 2,
) {
  const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)))
  shape.closePath()
  return new T.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSegments > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments,
  })
}

export function steeringGeometry(detail: DetailLevel) {
  const high = detail === 'high'
  const low = detail === 'low'
  const parts = new PaintedParts()
  const face = high ? new PaintedParts() : parts
  const hardware = high ? new PaintedParts() : parts
  const grips = high ? new PaintedParts() : parts
  const disk = (
    x: number,
    y: number,
    z: number,
    r: number,
    d: number,
    color: number,
    n = high ? 12 : low ? 4 : 8,
  ) => {
    const target = color === silver ? hardware : parts
    target.add(
      new T.CylinderGeometry(r, r, d, n)
        .rotateX(Math.PI / 2)
        .translate(x, y, z),
      color,
    )
  }
  const box = (w: number, h: number, d: number, r: number) =>
    high ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d)
  const outline = [
    [0, 0.091],
    [0.064, 0.088],
    [0.097, 0.073],
    [0.091, 0.036],
    [0.084, 0.006],
    [0.084, -0.064],
    [0.071, -0.077],
    [0.032, -0.081],
    [0, -0.089],
  ]
  const loop = [
    ...outline,
    ...outline
      .slice(1, -1)
      .reverse()
      .map(([x, y]) => [-x, y]),
  ]
  face.add(
    plate(loop, 0.024, 0.004, high ? 2 : low ? 0 : 1).translate(0, 0, -0.013),
    high ? 0xe2e5ec : 0x292c30,
  )
  parts.add(
    box(0.128, 0.079, 0.012, 0.006).translate(0, 0.036, 0.017),
    0x090d14,
  )
  parts.add(box(0.118, 0.01, 0.009, 0.004).translate(0, 0.083, 0.016), 0x080c10)
  disk(0, 0, -0.037, 0.034, 0.045, black)
  disk(0, 0, -0.061, 0.026, 0.009, silver)
  disk(0, 0, -0.067, 0.021, 0.007, 0x282e36)
  disk(0, 0, HUB_Z, 0.014, 0.003, 0x070910)
  for (const side of [-1, 1]) {
    const grip = [
      [0.112, -0.087, 0.005],
      [0.13, -0.054, 0.011],
      [0.133, -0.015, 0.014],
      [0.13, 0.032, 0.014],
      [0.119, 0.065, 0.009],
      [0.101, 0.074, 0.006],
      [0.079, 0.063, 0],
    ]
    if (high) {
      const seam = grip
        .slice(0, 6)
        .map(([x, y, z]) => [side * (x - 0.008), y, z + 0.011])
      grips.add(tube(seam, 0.00085, 20, 4), 0x1c1a1b)
    }
    grips.add(
      tube(
        grip.map(([a, b, c]) => [a * side, b, c]),
        0.014,
        high ? 28 : low ? 5 : 18,
        high ? 10 : low ? 4 : 8,
      ),
      high ? 0x242529 : 0x17191c,
    )
    grips.add(
      new T.SphereGeometry(
        0.014,
        high ? 12 : low ? 4 : 9,
        high ? 8 : low ? 3 : 6,
      ).translate(side * 0.112, -0.087, 0.005),
      high ? 0x242529 : black,
    )
    parts.add(
      box(0.056, 0.026, 0.021, 0.007).translate(side * 0.105, -0.018, 0.004),
      black,
    )
    parts.add(
      box(0.062, 0.028, 0.022, 0.008)
        .rotateZ(-side * 0.22)
        .translate(side * 0.1, 0.061, 0.011),
      0x242831,
    )
    for (const y of [-0.054, 0.004]) {
      const paddle = high
        ? plate(
            [
              [0.024, -0.011],
              [0.088, -0.022],
              [0.113, -0.017],
              [0.113, 0.016],
              [0.087, 0.026],
              [0.024, 0.009],
            ],
            0.005,
            0.002,
            1,
          )
        : new T.BoxGeometry(0.089, 0.038, 0.005).translate(0.0685, 0, 0.0025)
      if (side < 0) paddle.rotateY(Math.PI).translate(0, 0, 0.005)
      paddle.rotateY(-side * 0.16).translate(0, y, -0.053)
      face.add(paddle, high ? 0xffffff : 0x404651)
    }
    for (const [bx, by, z, left] of switches) {
      const ring = left === 'PIT' ? (side < 0 ? 0xb24c3e : 0xb88c42) : 0x777d81
      if (!low) disk(side * bx, by, z + 0.001, 0.0073, 0.004, 0x0c0e11)
      disk(side * bx, by, z + 0.003, 0.006, 0.002, ring)
      const cap =
        left === 'PIT'
          ? side < 0
            ? 0xb62222
            : 0xda850f
          : left === 'N'
            ? side < 0
              ? 0x235bb7
              : 0x008862
            : 0x25292e
      disk(side * bx, by, z + 0.005, 0.005, 0.003, high ? cap : 0x25292e)
    }
    if (!high) continue
    for (const y of [-0.047, 0.023]) {
      const roller = new T.CylinderGeometry(0.006, 0.006, 0.022, 10)
      hardware.add(roller.translate(side * 0.089, y, 0.015), 0x929ba4)
      for (let i = -3; i <= 3; i++)
        parts.add(
          new T.TorusGeometry(0.006, 0.00065, 4, 10)
            .rotateX(Math.PI / 2)
            .translate(side * 0.089, y + 0.003 * i, 0.015),
          black,
        )
    }
    for (const y of [-0.068, 0.078]) {
      disk(side * 0.058, y, 0.015, 0.0032, 0.003, silver)
      disk(side * 0.058, y, 0.0166, 0.0015, 0.0004, black, 6)
    }
    for (const y of [-0.054, 0.004]) {
      hardware.add(
        box(0.044, 0.012, 0.018, 0.003).translate(side * 0.04, y, -0.042),
        silver,
      )
      disk(side * 0.055, y, -0.03, 0.004, 0.008, silver, 8)
    }
  }
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.044
    if (!low) disk(x, -0.044, 0.016, 0.016, 0.003, 0x101215)
    if (high)
      disk(
        x,
        -0.044,
        0.018,
        0.0128,
        0.002,
        [0xc44b28, 0xc8982d, 0x2776cb][i + 1],
      )
    disk(x, -0.044, 0.021, 0.0115, 0.009, high ? 0x20242a : 0x484e55)
    if (high) {
      hardware.add(
        new T.TorusGeometry(0.0106, 0.00075, 4, 16).translate(
          x,
          -0.044,
          0.0254,
        ),
        0x464c54,
      )
    }
    disk(x, -0.044, 0.026, 0.0095, 0.002, 0x15181b)
    const angle = i * 0.52
    parts.add(
      new T.BoxGeometry(0.0018, 0.007, 0.001)
        .rotateZ(angle)
        .translate(
          x - Math.sin(angle) * 0.006,
          -0.044 + Math.cos(angle) * 0.006,
          0.0275,
        ),
      i === 0 ? 0xdbac58 : 0xe0e3e5,
    )
    if (!high) continue
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6
      const px = Math.sin(a)
      const py = Math.cos(a)
      parts.add(
        new T.BoxGeometry(0.0013, 0.0016, 0.007)
          .rotateZ(-a)
          .translate(x + 0.0115 * px, -0.044 + 0.0115 * py, 0.021),
        black,
      )
      const major = k % 3 === 0
      parts.add(
        new T.BoxGeometry(
          major ? 0.0011 : 0.0006,
          major ? 0.0028 : 0.0015,
          0.0006,
        )
          .rotateZ(-a)
          .translate(x + 0.0144 * px, -0.044 + 0.0144 * py, 0.0176),
        major ? 0xd4d7d9 : 0x81878c,
      )
    }
  }
  if (high)
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5
      disk(
        0.03 * Math.cos(a),
        0.03 * Math.sin(a),
        -0.058,
        0.0026,
        0.005,
        silver,
        6,
      )
    }
  return {
    body: parts.finish(),
    hardware: high ? hardware.finish() : undefined,
    face: high ? metricUV(face.finish(), 0.086, 0.086) : undefined,
    grips: high ? metricUV(grips.finish(), 0.117, 0.117) : undefined,
  }
}
