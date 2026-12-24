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

export function steeringAngle(turn: number) {
  return -turn * 1.55
}

function plate(points: number[][], depth: number, bevel: number) {
  const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)))
  shape.closePath()
  return new T.ExtrudeGeometry(shape, {
    depth,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
  })
}

export function steeringGeometry(detail: DetailLevel) {
  const high = detail === 'high'
  const low = detail === 'low'
  const parts = new PaintedParts()
  const face = high ? new PaintedParts() : parts
  const grips = high ? new PaintedParts() : parts
  const disk = (
    x: number,
    y: number,
    z: number,
    r: number,
    d: number,
    color: number,
    n = high ? 24 : low ? 4 : 16,
  ) => {
    parts.add(
      new T.CylinderGeometry(r, r, d, n)
        .rotateX(Math.PI / 2)
        .translate(x, y, z),
      color,
    )
  }
  const box = (w: number, h: number, d: number, r: number) =>
    high ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d)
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
  face.add(plate(loop, 0.024, 0.004).translate(0, 0, -0.013), 0x21252d)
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
    const x = side * GRIP_X
    const grip = [
      [0.112, -0.087, 0.005],
      [0.13, -0.054, 0.011],
      [0.133, -0.015, 0.014],
      [0.13, 0.032, 0.014],
      [0.119, 0.065, 0.009],
      [0.101, 0.074, 0.006],
      [0.079, 0.063, 0],
    ]
    grips.add(
      tube(
        grip.map(([a, b, c]) => [a * side, b, c]),
        0.017,
        high ? 40 : low ? 5 : 24,
        high ? 16 : low ? 4 : 12,
      ),
      0x24272e,
    )
    grips.add(
      new T.SphereGeometry(
        0.017,
        high ? 12 : low ? 4 : 9,
        high ? 8 : low ? 3 : 6,
      ).translate(side * 0.112, -0.087, 0.005),
      black,
    )
    parts.add(
      box(0.058, 0.034, 0.024, 0.009).translate(side * 0.105, -0.018, 0.004),
      black,
    )
    parts.add(
      box(0.065, 0.034, 0.026, 0.011)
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
          )
        : new T.BoxGeometry(0.089, 0.038, 0.005).translate(0.0685, 0, 0.0025)
      if (side < 0) paddle.rotateY(Math.PI).translate(0, 0, 0.005)
      paddle.rotateY(-side * 0.16).translate(0, y, -0.053)
      face.add(paddle, 0x404651)
    }
    const buttons = [
      [0.115, 0.06, 0x39eabc],
      [0.092, 0.057, 0xff443d],
      [0.077, 0.038, 0x52adff],
      [0.077, 0.012, 0xffc526],
    ]
    for (const [bx, by, color] of buttons) {
      if (!low) disk(side * bx, by, 0.026, 0.0105, 0.009, 0x090b10)
      disk(side * bx, by, 0.032, 0.0078, 0.006, color)
    }
    if (!high) continue
    for (const y of [-0.056, 0.035]) {
      parts.add(
        new T.TorusGeometry(0.017, 0.0016, 5, 18)
          .rotateX(Math.PI / 2)
          .translate(x, y, 0.013),
        0x666b74,
      )
    }
    for (const y of [-0.047, 0.023]) {
      const roller = new T.CylinderGeometry(0.009, 0.009, 0.026, 16)
      parts.add(roller.translate(side * 0.089, y, 0.015), 0x929ba5)
      for (let i = -3; i <= 3; i++)
        parts.add(
          new T.TorusGeometry(0.009, 0.001, 3, 10)
            .rotateX(Math.PI / 2)
            .translate(side * 0.089, y + 0.0035 * i, 0.015),
          black,
        )
    }
    for (const y of [-0.068, 0.078])
      disk(side * 0.058, y, 0.017, 0.0026, 0.003, silver, 6)
    disk(
      side * 0.066,
      -0.028,
      0.02,
      0.007,
      0.009,
      side > 0 ? 0xff753d : 0x54b8f7,
    )
  }
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.044
    if (!low) disk(x, -0.044, 0.02, 0.018, 0.01, 0x101117)
    disk(x, -0.044, 0.029, 0.014, 0.014, [0x1f85dd, 0xffb525, 0xe84743][i + 1])
    disk(x, -0.044, 0.037, 0.01, 0.002, black)
    parts.add(
      new T.BoxGeometry(0.004, 0.013, 0.003)
        .rotateZ(i * 0.38)
        .translate(x - i * 0.002, -0.038, 0.039),
      0xedf2f7,
    )
    if (high)
      for (let k = 0; k < 20; k++) {
        const a = (k * Math.PI) / 10
        const px = Math.sin(a),
          py = Math.cos(a)
        parts.add(
          new T.BoxGeometry(0.0016, 0.003, 0.009)
            .rotateZ(-a)
            .translate(x + 0.014 * px, -0.044 + 0.014 * py, 0.029),
          black,
        )
        if (k % 2 === 0)
          parts.add(
            new T.BoxGeometry(0.0014, 0.003, 0.001)
              .rotateZ(-a)
              .translate(x + 0.017 * px, -0.044 + 0.017 * py, 0.026),
            0xe8e9ec,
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
    face: high ? face.finish() : undefined,
    grips: high ? metricUV(grips.finish(), 0.09, 0.09) : undefined,
  }
}
