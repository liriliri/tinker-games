import type { DetailLevel } from '../../../lib/models/detail'
import * as THREE from 'three'
import type { FigureKit, Section } from './figureKit'

const V = THREE.Vector3
const skin = 2,
  kit = 1,
  red = 0xe51532,
  navy = 0x14233b

export const figureStyles = {
  'Pink track jacket': {
    hair: 'ponytail',
    colour: 0x48261e,
    outfit: 'track',
    tint: 0xef929e,
  },
  'Denim & pleats': {
    hair: 'ponytail',
    colour: 0x48261e,
    outfit: 'denim',
    tint: 0x71a1c6,
  },
  'Cap & jacket': { hair: 'cap', colour: 0x312330, outfit: 'jacket' },
  'Short hair & tee': { hair: 'short', colour: 0x39271e, outfit: 'tee' },
  'Long hair & jeans': { hair: 'long', colour: 0x542a1d, outfit: 'top' },
  'Long hair & skirt': { hair: 'long', colour: 0x41231b, outfit: 'skirt' },
  'Ponytail & jacket': { hair: 'ponytail', colour: 0x925f32, outfit: 'jacket' },
} as const
export type FigureStyle = (typeof figureStyles)[keyof typeof figureStyles]

export function spectatorUpperBody(
  k: FigureKit,
  detail: DetailLevel,
  style: FigureStyle,
  female: boolean,
) {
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
  const track = style.outfit === 'track'
  const denim = style.outfit === 'denim'
  const open = track || denim
  if (style.outfit === 'jacket' || open) {
    // Jacket cross sections: opening, shoulder width, front depth, back depth.
    const pattern = open
      ? [
          [0.006, 0, 0.081, 0.184, 0.137, 0.126],
          [0.048, 0, 0.081, 0.185, 0.14, 0.13],
          [0.057, 0, 0.084, 0.192, 0.143, 0.132],
          [0.207, 0, 0.069, 0.134, 0.113, 0.107],
          [0.322, q, 0.066, 0.14, 0.161, 0.112],
          [0.397, q, 0.064, 0.164, 0.196, 0.119],
          [0.482, q, 0.072, 0.161, 0.15, 0.12],
          [0.533, q, 0.078, 0.163, 0.115, 0.106],
          [0.602, q, 0.075, 0.103, 0.085, 0.083],
        ]
      : [
          [-0.004, 0, 0.055, female ? 0.191 : 0.178, 0.131, 0.12],
          [0.034, 0, 0.056, female ? 0.189 : 0.18, 0.133, 0.121],
          [0.056, 0, 0.055, 0.191, 0.142, 0.129],
          [
            female ? 0.21 : 0.23,
            0,
            0.047,
            female ? 0.126 : 0.176,
            female ? 0.106 : 0.132,
            0.118,
          ],
          ...(female
            ? [
                [0.335, q, 0.044, 0.144, 0.154, 0.119],
                [0.418, q, 0.041, 0.171, 0.196, 0.124],
              ]
            : []),
          [
            s - 0.106,
            q,
            0.039,
            female ? 0.168 : 0.192,
            female ? 0.173 : 0.144,
            0.13,
          ],
          [s - 0.045, q, 0.041, female ? 0.166 : 0.208, 0.132, 0.111],
          [s + 0.022, q, 0.061, 0.102, 0.087, 0.082],
        ]
    const shirt = pattern.map(
      ([y, z, w, , d]) => new V(w + 0.018, y, z + d - 0.014),
    )
    const left = shirt.map((v) => new V(-v.x, v.y, v.z))
    if (open) {
      panel(left.slice(0, 3), shirt.slice(0, 3), 0x222933)
      panel(left.slice(2, 4), shirt.slice(2, 4), 0xffffff, skin)
      panel(left.slice(3, 7), shirt.slice(3, 7), denim ? 0xffde57 : 0xfffdfa)
      panel(left.slice(6), shirt.slice(6), 0xffffff, skin)
      if (denim) {
        const path = [
          new V(-0.231, -0.008, 0.049),
          new V(-0.173, 0.094, 0.092),
          new V(-0.115, 0.216, 0.091),
          new V(-0.102, 0.4, 0.168),
          new V(-0.109, 0.493, 0.12),
          new V(-0.118, 0.542, 0.075),
          new V(-0.102, 0.59, -0.055),
          new V(-0.127, 0.47, -0.119),
          new V(-0.123, 0.22, -0.084),
          new V(-0.226, 0.01, -0.046),
        ]
        panel(
          path,
          path.map((v) => new V(v.x + 0.015, v.y, v.z)),
          0x222c3b,
        )
      }
      k.loft(
        [
          [-0.022, 0, 0.17, 0.117],
          [0.054, 0, 0.154, 0.113],
        ],
        0x222933,
      )
    } else panel(left, shirt, 0xf9f6f5)
    for (const side of [-1, 1]) {
      const rows = pattern.map(([y, z, w, r, d, back], i) => {
        const edge = i === pattern.length - 2 ? 0.01 : 0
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
          a.slice(1, -1),
          b.slice(1, -1),
          seam ? (track ? 0xffffff : 0x253a5f) : 0xffffff,
          seam ? 0 : kit,
          reverse,
        )
        const yoke = j >= 2
        panel(
          a.slice(-2),
          b.slice(-2),
          yoke && !open ? red : 0xffffff,
          yoke && !denim ? 0 : kit,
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
      panel(
        base,
        top,
        open ? 0xe8e7f3 : side > 0 ? red : 0xc3d4ff,
        open || side < 0 ? kit : 0,
        !reverse,
      )
      panel(top, lining, open ? 0xffffff : red, 0, !reverse)
      panel(lining, collar(0.086, -0.009), navy, 0, !reverse)
      if (detail === 'low') continue
      if (denim) {
        // Trace the pocket and flap across the same facets as the jacket.
        const patch = (t: number, offset: number) =>
          [1, 2, 3].map((j) => {
            const v = rows[5][j].clone().lerp(rows[6][j], t)
            if (j !== 2) v.lerp(rows[5][2].clone().lerp(rows[6][2], t), 0.25)
            v.z += offset
            return v
          })
        panel(patch(0.04, 0.005), patch(0.76, 0.005), 0xd1e4f1, kit, !reverse)
        const flap = patch(0.56, 0.012)
        flap[1].y -= 0.017
        panel(flap, patch(0.77, 0.012), 0xf3fcff, kit, !reverse)
        continue
      }
      if (track) {
        const slit = [
          new V(side * 0.14, 0.088, 0.112),
          new V(side * 0.099, 0.19, 0.106),
        ]
        panel(
          slit,
          slit.map((v) => new V(v.x + 0.009, v.y, v.z)),
          0xfffafa,
        )
        continue
      }
      const pocket = new V(
        side * (female ? 0.105 : 0.133),
        0.136,
        female ? 0.104 : 0.113,
      )
      k.box(0.008, 0.105, 0.006, {
        ...pocket,
        rz: side * 0.38,
        rx: 0.22,
        colour: 0xb4bece,
      })
    }
    if (!open)
      for (let i = 0; i < 3; i++)
        k.box(0.029, 0.027, 0.006, {
          x: (female ? 0.064 : 0.073) + i * 0.029,
          y: s - 0.123,
          z: q + (female ? 0.177 : 0.141) - i * 0.005,
          ry: 0.17,
          colour: [0x54ec75, 0xffe742, red][i],
        })
    if (!open)
      k.loft(
        [
          [s - 0.048, q, 0.084, 0.099],
          [s + 0.018, q, 0.073, 0.085],
        ],
        0xfaf7f7,
        0,
        5,
      )
  } else {
    const striped = style.outfit === 'tee'
    const bodice: Section[] = female
      ? [
          [0.19, 0, 0.119, 0.099],
          [0.318, -0.005, 0.134, 0.119],
          [0.379, 0.012, 0.165, 0.151],
          [0.415, 0.019, 0.172, 0.163],
          [0.453, 0.011, 0.17, 0.152],
        ]
      : [
          [0.19, 0, 0.17, 0.113],
          [0.38, q, 0.182, 0.132],
        ]
    k.loft(
      [
        [
          style.outfit === 'skirt' ? 0.01 : -0.018,
          0,
          female ? 0.197 : 0.19,
          0.132,
        ],
        [0.063, 0, female ? 0.17 : 0.185, 0.129],
        ...bodice,
        [0.495, q, female ? 0.163 : 0.206, 0.12],
        [0.55, q, female ? 0.136 : 0.165, 0.102],
        [0.582, q, 0.081, 0.079],
      ],
      0xffffff,
      kit,
    )
    k.loft(
      [
        [0.566, q, 0.109, 0.093],
        [0.591, q, 0.079, 0.076],
      ],
      0xf6f2e7,
      0,
      6,
    )
    if (striped) {
      const stripe: Section[] = female
        ? bodice.slice(1, 3).map(([y, z, w, d]) => [y, z, w + 0.004, d + 0.004])
        : [
            [0.29, q, 0.183, 0.134],
            [0.346, q, 0.187, 0.137],
          ]
      k.loft(stripe, 0xf6f2e7)
    }
  }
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
  // Keep a blank face at every detail level.
  k.loft(
    [
      [s + 0.076, z + 0.058, 0.038, 0.046],
      [s + 0.094, z + 0.026, 0.058, 0.079],
      [s + 0.157, z + 0.004, female ? 0.077 : 0.083, 0.101],
      [s + 0.21, z, female ? 0.081 : 0.085, 0.107],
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
    style.colour,
    0,
    4,
  )
  if (style.hair === 'ponytail' || style.hair === 'long') {
    const loose = style.hair === 'long'
    // Swept hairline rises at the part and drops behind the temples.
    const count = detail === 'low' ? 10 : 16
    const ring = (level: number) =>
      Array.from({ length: count + 1 }, (_, i) => {
        const t = (i * 2 * Math.PI) / count - (loose ? 0.18 : 0)
        const front = Math.cos(t)
        const side = Math.sin(t)
        const y = [
          0.14 + 0.116 * Math.max(0, loose ? Math.cos(t + 0.18) : front) ** 3,
          0.244 + 0.027 * front,
          0.296,
          0.31,
        ][level]
        return new V(
          side * [0.098, 0.099, 0.065, 0.015][level] - level * 0.004,
          s + y,
          z + front * [0.123, 0.12, 0.083, 0.025][level] - 0.012,
        )
      })
    const rings = [0, 1, 2, 3].map(ring)
    for (let i = 0; i < 3; i++)
      panel(rings[i], rings[i + 1], style.colour, 0, true)
    k.loft(
      [
        [s + 0.29, z - 0.016, 0.058, 0.067],
        [s + 0.313, z - 0.012, 0.021, 0.03, -0.012],
      ],
      style.colour,
      0,
      4,
    )
    if (loose) {
      // Tuck the sides behind the ears and spread the lengths over the back.
      k.loft(
        [
          [s - 0.255, z - 0.175, 0.086, 0.023, 0.015],
          [s - 0.203, z - 0.19, 0.163, 0.033, 0.008],
          [s - 0.122, z - 0.201, 0.179, 0.049],
          [s - 0.045, z - 0.156, 0.149, 0.052],
          [s + 0.061, z - 0.105, 0.113, 0.067],
          [s + 0.156, z - 0.074, 0.099, 0.078],
          [s + 0.222, z - 0.044, 0.09, 0.087],
        ],
        style.colour,
        0,
        6,
      )
      for (const side of [-1, 1]) {
        const tip = side < 0 ? -0.209 : -0.174
        k.loft(
          [
            [s + tip, z - 0.14, 0.012, 0.014, side * 0.166],
            [s - 0.109, z - 0.149, 0.044, 0.044, side * 0.161],
            [s - 0.024, z - 0.098, 0.042, 0.058, side * 0.119],
            [s + 0.064, z - 0.056, 0.026, 0.046, side * 0.096],
            [s + 0.158, z - 0.046, 0.023, 0.036, side * 0.081],
            [s + 0.216, z - 0.038, 0.018, 0.03, side * 0.076],
          ],
          style.colour,
          0,
          4,
        )
      }
    } else {
      k.loft(
        [
          [s - 0.108, z - 0.211, 0.028, 0.029, 0.032],
          [s - 0.018, z - 0.23, 0.058, 0.045, 0.024],
          [s + 0.08, z - 0.18, 0.054, 0.045],
          [s + 0.21, z - 0.16, 0.048, 0.051],
          [s + 0.254, z - 0.113, 0.039, 0.043],
          [s + 0.26, z - 0.094, 0.023, 0.028],
        ],
        style.colour,
        0,
        4,
      )
    }
    for (const side of [-1, 1])
      k.loft(
        [
          [s + 0.124, z, 0.009, 0.011, side * 0.088],
          [s + 0.159, z, 0.016, 0.023, side * 0.091],
          [s + 0.178, z, 0.012, 0.015, side * 0.09],
        ],
        0xffeadb,
        skin,
        3,
      )
    return headStart
  }
  if (style.hair !== 'cap') {
    const hair = style.colour
    k.loft(
      [
        [s + 0.21, z - 0.005, 0.096, 0.118],
        [s + 0.253, z - 0.004, 0.098, 0.12],
        [s + 0.289, z - 0.011, 0.078, 0.091, -0.009],
        [s + 0.305, z - 0.019, 0.036, 0.052, -0.018],
      ],
      hair,
      0,
      6,
    )
    return headStart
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
