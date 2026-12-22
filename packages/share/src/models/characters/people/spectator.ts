import type { DetailLevel } from '../../../lib/models/detail'
import * as THREE from 'three'
import type { FigureKit } from './figureKit'

const V = THREE.Vector3
const skin = 2,
  kit = 1,
  red = 0xe51532,
  navy = 0x14233b

export function spectatorUpperBody(k: FigureKit, detail: DetailLevel) {
  const collarSteps = detail === 'high' ? 12 : detail === 'medium' ? 7 : 4
  const brimSteps = detail === 'high' ? 20 : detail === 'medium' ? 12 : 6
  const s = 0.58,
    q = -0.02
  // Each strip joins matching edges of two panels, ordered from hem to collar.
  function panel(
    a: THREE.Vector3[],
    b: THREE.Vector3[],
    colour: number,
    mask = 0,
    reverse = false,
  ) {
    const points: THREE.Vector3[] = []
    for (let i = 1; i < a.length; i++) {
      const j = i - 1
      points.push(a[j], b[j], a[i], a[i], b[j], b[i])
    }
    k.triangles(reverse ? points.reverse() : points, colour, mask)
  }
  // Jacket cross sections: opening, shoulder width, front depth, back depth.
  const pattern = [
    [-0.004, 0, 0.055, 0.178, 0.131, 0.12],
    [0.034, 0, 0.056, 0.18, 0.133, 0.121],
    [0.056, 0, 0.055, 0.191, 0.142, 0.129],
    [0.23, 0, 0.047, 0.176, 0.132, 0.118],
    [s - 0.106, q, 0.039, 0.192, 0.144, 0.13],
    [s - 0.045, q, 0.041, 0.208, 0.132, 0.111],
    [s + 0.022, q, 0.061, 0.102, 0.087, 0.082],
  ]
  const shirt = pattern.map(
    ([y, z, w, , d]) => new V(w + 0.018, y, z + d - 0.014),
  )
  panel(
    shirt.map((v) => new V(-v.x, v.y, v.z)),
    shirt,
    0xf9f6f5,
  )
  for (const side of [-1, 1]) {
    const rows = pattern.map(([y, z, w, r, d, back], i) => {
      const edge = i === 5 ? 0.01 : 0
      return [
        [w, d],
        [w + 0.006, d + 0.001],
        [r * (i === 3 ? 0.56 : 0.66), d * (i === 3 ? 0.97 : 0.89)],
        [r * 0.9, d * 0.55],
        [r, 0],
        [r * 0.84, -back * 0.68],
        [r * 0.48, -back * 0.96],
        [0, -back],
      ].map(
        ([x, depth], j) =>
          new V(side * x, y - (j >= 3 && j <= 5 ? edge : 0), z + depth),
      )
    })
    const reverse = side < 0
    const lip = rows.map((row) => row[0])
    panel(
      lip.map((v) => new V(v.x, v.y, v.z - 0.021)),
      lip,
      navy,
      0,
      reverse,
    )
    for (let j = 0; j < 7; j++) {
      const a = rows.map((row) => row[j]),
        b = rows.map((row) => row[j + 1])
      const seam = j === 0
      panel(
        a.slice(0, 2),
        b.slice(0, 2),
        seam ? navy : 0xc1cde2,
        seam ? 0 : kit,
        reverse,
      )
      panel(
        a.slice(1, 6),
        b.slice(1, 6),
        seam ? 0x253a5f : 0xffffff,
        seam ? 0 : kit,
        reverse,
      )
      const yoke = j >= 2
      panel(
        a.slice(5),
        b.slice(5),
        yoke ? red : 0xffffff,
        yoke ? 0 : kit,
        reverse,
      )
    }
    // Open stand collar, with a dark lining and red top edge.
    const arc = Array.from(
      { length: collarSteps + 1 },
      (_, i) => side * (0.65 + (i * (Math.PI - 0.65)) / collarSteps),
    )
    const collar = (r: number, y: number) =>
      arc.map(
        (t) =>
          new V(
            r * Math.sin(t),
            s + y - 0.018 * Math.cos(t),
            q + r * Math.cos(t),
          ),
      )
    const base = collar(0.095, -0.006),
      top = collar(0.106, 0.076),
      lining = collar(0.099, 0.076)
    panel(base, top, side > 0 ? red : 0xc3d4ff, side > 0 ? 0 : kit, !reverse)
    panel(top, lining, red, 0, !reverse)
    panel(lining, collar(0.086, -0.009), navy, 0, !reverse)
    if (detail === 'low') continue
    const pocket = new V(side * 0.133, 0.136, 0.113)
    k.box(0.008, 0.105, 0.006, {
      ...pocket,
      rz: side * 0.38,
      rx: 0.22,
      colour: 0xb4bece,
    })
  }
  for (let i = 0; i < 3; i++)
    k.box(0.029, 0.027, 0.006, {
      x: 0.073 + i * 0.029,
      y: s - 0.123,
      z: q + 0.141 - i * 0.005,
      ry: 0.17,
      colour: [0x54ec75, 0xffe742, red][i],
    })
  k.loft(
    [
      [s - 0.048, q, 0.084, 0.099],
      [s + 0.018, q, 0.073, 0.085],
    ],
    0xfaf7f7,
    0,
    5,
  )
  k.loft(
    [
      [s - 0.004, q, 0.055, 0.062],
      [s + 0.115, q + 0.006, 0.056, 0.061],
    ],
    0xffffff,
    skin,
    4,
  )
  const headStart = k.pos.length
  const z = q + 0.023
  // Broad cheek planes, a tapered jaw and a small angular nose.
  k.loft(
    [
      [s + 0.076, z + 0.058, 0.038, 0.046],
      [s + 0.094, z + 0.026, 0.058, 0.079],
      [s + 0.157, z + 0.004, 0.083, 0.101],
      [s + 0.21, z, 0.085, 0.107],
      [s + 0.258, z, 0.075, 0.09],
    ],
    0xffffff,
    skin,
    3,
  )
  k.loft(
    [
      [s + 0.104, z - 0.058, 0.063, 0.049],
      [s + 0.163, z - 0.043, 0.087, 0.069],
      [s + 0.231, z - 0.029, 0.091, 0.086],
    ],
    0x312330,
    0,
    4,
  )
  k.loft(
    [
      [s + 0.142, z + 0.101, 0.004, 0.007],
      [s + 0.153, z + 0.105, 0.014, 0.021],
      [s + 0.2, z + 0.1, 0.004, 0.006],
    ],
    0xffecd9,
    skin,
    2,
  )
  for (const side of [-1, 1]) {
    k.loft(
      [
        [s + 0.138, z + 0.002, 0.009, 0.014, side * 0.081],
        [s + 0.173, z, 0.016, 0.022, side * 0.089],
        [s + 0.187, z - 0.005, 0.01, 0.015, side * 0.09],
      ],
      0xffdbb9,
      skin,
      3,
    )
    if (detail !== 'low')
      k.box(0.026, 0.0019, 0.002, {
        x: side * 0.012,
        y: s + 0.126,
        z: z + 0.102,
        rz: side * 0.083,
        colour: 0xa95135,
      })
  }
  k.loft(
    [
      [s + 0.205, z, 0.096, 0.114],
      [s + 0.252, z - 0.005, 0.093, 0.108],
      [s + 0.294, z - 0.012, 0.064, 0.077],
      [s + 0.31, z - 0.013, 0.016, 0.021],
    ],
    navy,
    0,
    4,
  )
  // The visor curves down at the temples and lifts at the centre.
  const brim = (front: boolean, dy: number) =>
    Array.from({ length: brimSteps + 1 }, (_, i) => {
      const u = (2 * i) / brimSteps - 1
      return new V(
        0.093 * u,
        s + 0.228 - 0.032 * u * u + dy,
        z + (front ? 0.194 - 0.092 * u * u : 0.077 - 0.042 * u * u),
      )
    })
  const a = brim(false, 0),
    b = brim(true, 0),
    c = brim(true, -0.007),
    d = brim(false, -0.007)
  panel(a, b, 0x30415b)
  panel(b, c, 0x566075)
  panel(c, d, 0x11192c)
  for (const i of [0, brimSteps])
    panel([a[i], d[i]], [b[i], c[i]], navy, 0, i === brimSteps)
  return headStart
}
