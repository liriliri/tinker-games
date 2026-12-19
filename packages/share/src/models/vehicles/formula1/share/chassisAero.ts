/**
 * The aero: floor, diffuser, wings, bargeboards and the halo.
 *
 * BODY-UV (shared with the livery and materials): u = nose to tail, v = around the ring - 0 right, 0.25 top, 0.50 left, 0.75 floor.
 */

import { mergeGeometries } from '../../../../lib/three/geometry'
import {
  WEAVE,
  bladeGeometry,
  bodyLoft,
  bodySection,
  buildWingGeometry,
  glossUV,
  loftSolid,
  loftUV,
  matteUV,
  plateGeometry,
  smooth,
  strutRing,
  verticalLoft,
  type BladePathPoint,
  type Station,
  type VerticalRow,
  type WingStation,
} from './chassisGeometry'
import {
  FW_HALF_SPAN,
  FW_MAX_X,
  RW_CHORD,
  RW_HALF_SPAN,
  RW_MAIN_Y,
  type DetailSpec,
} from './chassisSpec'
import { haloCurve, haloProfile, sweepUpLocked } from './liveryHelmet'
import * as THREE from 'three'

const FLOOR_ROWS = [
  { z: -1.64, hw: 0.27, y: 0.066 },
  { z: -1.4, hw: 0.48, y: 0.062 },
  { z: -1.12, hw: 0.66, y: 0.058 },
  { z: -0.82, hw: 0.76, y: 0.055 },
  { z: -0.4, hw: 0.806, y: 0.052 },
  { z: 0.2, hw: 0.824, y: 0.05 },
  { z: 0.8, hw: 0.82, y: 0.05 },
  { z: 1.2, hw: 0.782, y: 0.054 },
  { z: 1.44, hw: 0.7, y: 0.062 },
  // DIFFUSER EXIT HEIGHT. The regulation limit is 175 mm above the reference plane.
  { z: 1.62, hw: 0.598, y: 0.074 },
  { z: 1.86, hw: 0.54, y: 0.104 },
  { z: 2.12, hw: 0.512, y: 0.15 },
  { z: 2.32, hw: 0.502, y: 0.19 },
  { z: 2.43, hw: 0.498, y: 0.206 },
]

export function buildFloor(D: DetailSpec): THREE.BufferGeometry {
  const cols = D.extras ? 14 : 8
  const sections = FLOOR_ROWS.map((r) => {
    const pts: THREE.Vector3[] = []
    // THE FLOOR RING MUST NOT BE WOUND INSIDE OUT, and it is the single largest
    // flat area on the car. `loft` needs (ring tangent) x (row direction) to
    // point OUT. Rows run +Z, so the TOP edge must be traversed right -> left
    //   (-1,0,0) x (0,0,1) = (0,+1,0) — up, which is what a top face wants
    // and the BOTTOM edge left -> right
    //   (+1,0,0) x (0,0,1) = (0,-1,0) — down.
    // Wound the other way the top face is back-face culled from above.
    for (let i = 0; i < cols; i++) {
      const t = i / (cols - 1)
      pts.push(new THREE.Vector3(r.hw - 2 * r.hw * t, r.y, r.z))
    }
    for (let i = 0; i < cols; i++) {
      const t = i / (cols - 1)
      pts.push(new THREE.Vector3(-r.hw + 2 * r.hw * t, r.y - 0.024, r.z))
    }
    return pts
  })
  const g = loftSolid(sections, { closed: true })
  // Flat part: project UVs from XZ, in metres, so the weave does not smear.
  const uv = g.getAttribute('uv')
  const pos = g.getAttribute('position')
  const k = 1 / WEAVE.carbonMatte[0]
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, pos.getX(i) * k, pos.getZ(i) * k)
  uv.needsUpdate = true
  g.computeVertexNormals()
  return g
}

// TEA-TRAY CLOSEOUT — the solid volume between the floor's upper surface and the
// underside of the nose and the tub. A 40-110 mm horizontal slot there (tub
// `yBot` 0.132 -> 0.064 against floor `y` 0.058 -> 0.050) let a head-on camera
// look straight through at a wide, flat, SKY-FACING patch of floor. On a real
// car that volume is solid: the splitter and the tub's lower skin.
export function buildUnderbodyCloseout(D: DetailSpec): THREE.BufferGeometry {
  const ring = Math.max(10, D.ring >> 1)
  return bodyLoft(
    [
      { z: -1.646, hw: 0.236, yBot: 0.064, yTop: 0.17, nTop: 5.0, nBot: 6.0 },
      { z: -1.4, hw: 0.252, yBot: 0.061, yTop: 0.18, nTop: 5.4, nBot: 6.0 },
      { z: -1.12, hw: 0.296, yBot: 0.057, yTop: 0.134, nTop: 6.0, nBot: 6.0 },
      { z: -0.82, hw: 0.334, yBot: 0.054, yTop: 0.1, nTop: 6.0, nBot: 6.0 },
      { z: -0.5, hw: 0.358, yBot: 0.052, yTop: 0.08, nTop: 6.0, nBot: 6.0 },
      { z: -0.18, hw: 0.372, yBot: 0.051, yTop: 0.07, nTop: 6.0, nBot: 6.0 },
      { z: 0.12, hw: 0.374, yBot: 0.049, yTop: 0.066, nTop: 6.0, nBot: 6.0 },
      { z: 0.4, hw: 0.356, yBot: 0.049, yTop: 0.066, nTop: 6.0, nBot: 6.0 },
      { z: 0.64, hw: 0.322, yBot: 0.05, yTop: 0.07, nTop: 6.0, nBot: 6.0 },
    ],
    ring,
    { tile: WEAVE.carbonMatte },
  )
}

export function buildDiffuser(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  // THREE strakes a side, 16 mm thick and unevenly pitched; four a side plus a keel
  const strakes = D.strakes ? 2 : 0
  for (const side of [-1, 1]) {
    const wall = plateGeometry(
      [
        [1.5, 0.036],
        [2.448, 0.034],
        [2.448, 0.226],
        [2.3, 0.2],
        [2.12, 0.156],
        [1.9, 0.112],
        [1.68, 0.082],
        [1.54, 0.058],
      ],
      0.02,
      { curveSegments: 2, bevel: 0.15 },
    )
    wall.translate(side * 0.5, 0, 0)
    parts.push(matteUV(wall))

    for (let i = 0; i < strakes; i++) {
      const f = i / Math.max(1, strakes - 1)
      const x = side * (0.168 + f * 0.244)
      const zStart = 1.96 + f * 0.13
      // Bottom edge at 72 mm, not 44 mm: a strake that reaches the deck reads as a tooth.
      const s = plateGeometry(
        [
          [zStart, 0.076],
          [2.438, 0.072],
          [2.438, 0.202 - f * 0.026],
          [zStart, 0.104 + f * 0.014],
        ],
        0.02,
        { bevel: 0.15 },
      )
      s.translate(x, 0, 0)
      parts.push(matteUV(s))
    }

    if (D.extras) {
      for (let i = 0; i < 2; i++) {
        const fin: BladePathPoint[] = []
        for (let k = 0; k <= 3; k++) {
          const t = k / 3
          fin.push({
            x: side * (0.5 + 0.008 + t * 0.03),
            z: 2.18 + i * 0.13 + t * 0.07,
            y0: 0.156 + i * 0.034,
            y1: 0.19 + i * 0.034 + t * 0.008,
          })
        }
        parts.push(bladeGeometry(fin, 0.01))
      }
    }
  }

  const keel = plateGeometry(
    [
      [1.7, 0.07],
      [2.44, 0.062],
      [2.44, 0.216],
      [2.14, 0.17],
      [1.84, 0.1],
    ],
    0.026,
    { curveSegments: 2, bevel: 0.15 },
  )
  parts.push(matteUV(keel))

  const gurney = new THREE.BoxGeometry(1.0, 0.028, 0.012)
  gurney.translate(0, 0.218, 2.436)
  parts.push(matteUV(gurney))
  return mergeGeometries(parts)
}

export function buildRearEnd(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []

  const rows: THREE.Vector3[][] = []
  const stations: Station[] = [
    { z: 1.94, hw: 0.108, yBot: 0.3, yTop: 0.47 },
    { z: 2.12, hw: 0.1, yBot: 0.302, yTop: 0.452 },
    { z: 2.3, hw: 0.088, yBot: 0.308, yTop: 0.43 },
    { z: 2.45, hw: 0.072, yBot: 0.318, yTop: 0.408 },
    { z: 2.492, hw: 0.052, yBot: 0.33, yTop: 0.392 },
  ]
  for (const s of stations)
    rows.push(bodySection(D.extras ? 16 : 10, { ...s, nTop: 3.0, nBot: 3.0 }))
  {
    const g = loftSolid(rows, { closed: true })
    g.computeVertexNormals()
    parts.push(loftUV(g, rows, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1]))
  }

  const box = new THREE.BoxGeometry(0.132, 0.168, 0.036)
  box.translate(0, 0.318, 2.472)
  parts.push(matteUV(box))

  if (D.extras) {
    const fair = plateGeometry(
      [
        [1.98, 0.462],
        [2.32, 0.452],
        [2.33, 0.51],
        [2.0, 0.52],
      ],
      0.15,
      { curveSegments: 2 },
    )
    parts.push(matteUV(fair))
  }
  return mergeGeometries(parts)
}

export function buildFloorFences(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    for (let i = 0; i < D.fences; i++) {
      const f = i / Math.max(1, D.fences - 1)
      const path: BladePathPoint[] = []
      const steps = D.extras ? 7 : 4
      for (let k = 0; k <= steps; k++) {
        const t = k / steps
        const z = -1.66 + t * (0.76 + f * 0.18)
        const x =
          side * (0.18 + f * 0.15 + Math.pow(t, 1.5) * (0.36 + f * 0.18))
        const h = 0.055 + f * 0.02 + Math.sin(t * Math.PI) * 0.048
        path.push({ x, z, y0: 0.052 - t * 0.008, y1: 0.052 + h })
      }
      parts.push(bladeGeometry(path, 0.011))
    }
    const edge: BladePathPoint[] = []
    for (let k = 0; k <= 8; k++) {
      const t = k / 8
      const z = -0.7 + t * 2.1
      const hw =
        0.76 +
        Math.sin(t * Math.PI) * 0.07 -
        Math.pow(Math.max(0, t - 0.72) / 0.28, 2) * 0.22
      edge.push({
        x: side * hw,
        z,
        y0: 0.046,
        y1: 0.078 + Math.sin(t * Math.PI) * 0.014,
      })
    }
    parts.push(bladeGeometry(edge, 0.016))
  }
  return mergeGeometries(parts)
}

export function buildBargeboards(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const steps = D.extras ? 6 : 3
  for (const side of [-1, 1]) {
    const outer: BladePathPoint[] = []
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const z = -1.18 + t * 0.56
      const x = side * (0.43 + Math.pow(t, 1.4) * 0.3)
      outer.push({
        x,
        z,
        y0: 0.13 + t * 0.06,
        y1: 0.33 + t * 0.09,
      })
    }
    parts.push(bladeGeometry(outer, 0.014))

    const inner: BladePathPoint[] = []
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const z = -1.32 + t * 0.5
      const x = side * (0.3 + Math.pow(t, 1.6) * 0.2)
      inner.push({
        x,
        z,
        y0: 0.09 + t * 0.03,
        y1: 0.23 + t * 0.07,
      })
    }
    parts.push(bladeGeometry(inner, 0.011))

    if (D.extras) {
      const wing: BladePathPoint[] = []
      for (let k = 0; k <= 4; k++) {
        const t = k / 4
        const z = -0.86 + t * 0.32
        const x = side * (0.52 + t * 0.18)
        wing.push({
          x,
          z,
          y0: 0.408 + t * 0.01,
          y1: 0.436 + t * 0.014,
        })
      }
      parts.push(bladeGeometry(wing, 0.01))
    }
  }
  return mergeGeometries(parts)
}

// FRONT WING — four cambered elements on a sculpted endplate.
//
// **each element's leading edge must sit BEHIND and ABOVE the previous
// element's trailing edge, with an open slot between them.** Get the stagger
// wrong and the flaps hide inside the mainplane's chord footprint; the wing
// silhouettes as one flat slab. The table below is a ladder: `zLE` is the root
// leading edge, `chord` shrinks going up the stack.
//
// Elements 2-4 stop at the regulation neutral zone (|x| < 0.125 m). Outboard,
// every element sweeps back, rises and ROLLS up into the endplate.
//
// The whole assembly goes to `carbonMatte`: it is the largest near-flat carbon
// area on the car and faces the sky, so on the gloss `carbon` material it
// mirrors the whole hemisphere and reads as one navy-blue slab.
export function buildFrontWing(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const hs = FW_HALF_SPAN
  const NEUTRAL = 0.125 // half-width of the mandated neutral central section

  // The stack is NEARLY FLAT: a real 2022-spec wing rolls maybe 20 deg and does
  // it in the last 100 mm against the endplate, so keep it inside the 250 mm cap.
  const elements: {
    zLE: number
    chord: number
    y: number
    aoa: number
    tipRise: number
    from: number
    sweep: number
    roll: number
  }[] = [
    {
      zLE: -3.105,
      chord: 0.3,
      y: 0.04,
      aoa: 0.08,
      tipRise: 0.02,
      from: 0.0,
      sweep: 0.058,
      roll: 0.12,
    },
    {
      zLE: -2.94,
      chord: 0.266,
      y: 0.084,
      aoa: 0.18,
      tipRise: 0.024,
      from: NEUTRAL,
      sweep: 0.066,
      roll: 0.2,
    },
    {
      zLE: -2.808,
      chord: 0.234,
      y: 0.13,
      aoa: 0.27,
      tipRise: 0.027,
      from: NEUTRAL,
      sweep: 0.074,
      roll: 0.27,
    },
    {
      zLE: -2.692,
      chord: 0.204,
      y: 0.176,
      aoa: 0.35,
      tipRise: 0.03,
      from: NEUTRAL,
      sweep: 0.082,
      roll: 0.34,
    },
  ]

  // Element tip. It must land INSIDE the endplate's inner face (hs - 0.007).
  const hsE = hs - 0.002
  const station = (e: (typeof elements)[number], x: number): WingStation => {
    const a = Math.abs(x) / hs
    const b = THREE.MathUtils.clamp(
      (Math.abs(x) - e.from) / (hsE - e.from || 1),
      0,
      1,
    )
    return {
      x,
      zLE: e.zLE + Math.pow(b, 1.8) * e.sweep,
      y: e.y + Math.pow(b, 2.4) * e.tipRise,
      chord: e.chord * (1 - Math.pow(b, 2.4) * 0.22),
      // A shallow washout ramp: the tip must not gain so much incidence that its
      // trailing edge climbs back above the 250 mm box.
      aoa: e.aoa * (1 + b * 0.15),
      roll: Math.sign(x || 1) * Math.pow(smooth(0.9, 1.0, a), 1.2) * e.roll,
    }
  }
  for (const e of elements) {
    const steps = D.wingSteps
    // Elements 2-4 are TWO separate spans with the nose between them.
    const spans =
      e.from > 0
        ? [
            [-hsE, -e.from],
            [e.from, hsE],
          ]
        : [[-hsE, hsE]]
    for (const [x0, x1] of spans) {
      const stations: WingStation[] = []
      for (let i = 0; i <= steps; i++)
        stations.push(station(e, x0 + (x1 - x0) * (i / steps)))
      parts.push(
        buildWingGeometry(stations, {
          // Camber 0.115 over a 300 mm chord droops the mainplane 35 mm below its LE.
          profileN: D.wingN,
          thickness: 0.058,
          camber: 0.072,
          tile: WEAVE.carbonMatte,
          // 4.7 mm leading-edge radius and a 7.8 mm chamfered trailing edge.
          nose: 2.05,
          te: 0.026,
          teChamfer: 0.02,
        }),
      )
    }
  }

  // ---- endplate --- drawn in (z, y), top edge following the element staircase,
  // whole plate inside the 250 mm box.
  const epOutline: [number, number][] = [
    [-3.152, 0.006],
    [-2.9, 0.0],
    [-2.68, 0.006],
    [-2.56, 0.02],
    [-2.505, 0.052],
    [-2.48, 0.12],
    [-2.474, 0.186],
    [-2.492, 0.234],
    [-2.548, 0.252],
    [-2.7, 0.234],
    [-2.9, 0.172],
    [-3.062, 0.1],
    [-3.14, 0.046],
  ]
  for (const side of [-1, 1]) {
    // The outboard face is not flat: it rolls out at the bottom (the footplate
    // tuck) and flicks out at the top trailing corner, both capped so the widest
    // point stays inboard of FW_MAX_X.
    const g = plateGeometry(epOutline, 0.014, {
      curveSegments: D.extras ? 5 : 2,
      bevel: 0.15,
      curl: (y, z) =>
        side *
        (smooth(0.07, 0.004, y) * 0.019 + // footplate roll-out
          smooth(0.15, 0.25, y) * smooth(-2.62, -2.47, z) * 0.026), // upper flick
    })
    g.translate(side * hs, 0, 0)
    parts.push(matteUV(g))

    const foot: BladePathPoint[] = []
    const fsteps = D.extras ? 7 : 4
    for (let k = 0; k <= fsteps; k++) {
      const t = k / fsteps
      const z = -3.13 + t * 0.66
      foot.push({
        x: side * Math.min(FW_MAX_X, hs - 0.002 + Math.pow(t, 1.7) * 0.026),
        z,
        y0: 0.006 + Math.pow(t, 2) * 0.012,
        y1: 0.024 + Math.pow(t, 1.4) * 0.034,
      })
    }
    parts.push(bladeGeometry(foot, 0.012))

    if (D.extras) {
      const dive: WingStation[] = []
      for (let k = 0; k <= 5; k++) {
        const t = k / 5
        dive.push({
          x: side * Math.min(FW_MAX_X, hs + 0.008 + t * 0.02),
          zLE: -2.62 + t * 0.036,
          y: 0.158 + t * 0.026,
          chord: 0.132 - t * 0.034,
          aoa: 0.24 + t * 0.14,
          roll: side * t * 0.3,
        })
      }
      if (side < 0) dive.reverse()
      parts.push(
        buildWingGeometry(dive, {
          profileN: 5,
          thickness: 0.085,
          camber: 0.1,
          tile: WEAVE.carbonMatte,
        }),
      )

      for (let i = 0; i < 2; i++) {
        const st: BladePathPoint[] = []
        for (let k = 0; k <= 4; k++) {
          const t = k / 4
          st.push({
            x: side * (0.59 + i * 0.13 + t * 0.026),
            z: -3.02 + t * 0.28,
            y0: 0.01,
            y1: 0.046 + i * 0.006 + t * 0.024,
          })
        }
        parts.push(bladeGeometry(st, 0.01))
      }
    }
  }

  // ---- nose-to-mainplane pylons --- aerofoil-section struts, not slabs: they
  // are in every head-on shot.
  for (const side of [-1, 1]) {
    const rows: VerticalRow[] = []
    const steps = D.extras ? 5 : 2
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      rows.push({
        y: 0.052 + t * 0.116,
        ring: strutRing(
          D.extras ? 12 : 8,
          -3.026 - t * 0.024,
          0.168 - t * 0.022,
          0.03 - t * 0.006,
        ),
      })
    }
    const p = verticalLoft(rows)
    p.translate(side * 0.062, 0, 0)
    parts.push(p)
  }
  return mergeGeometries(parts)
}

// REAR WING — main plane, two beam-wing elements, sculpted endplates.
// Split gloss / matte for the same reason as the front wing: big flat endplates
// on a full clearcoat lobe mirror the sky.
export function buildRearWing(D: DetailSpec): {
  gloss: THREE.BufferGeometry
  matte: THREE.BufferGeometry
} {
  const parts: THREE.BufferGeometry[] = []
  const matte: THREE.BufferGeometry[] = []
  const hs = RW_HALF_SPAN

  // Main plane — spoon-shaped, tips rolling up into the endplates. RW_MAIN_Y
  // drives the DRS flap hinge; see DRS_HINGE.
  const main: WingStation[] = []
  for (let i = 0; i <= D.wingSteps; i++) {
    const t = i / D.wingSteps
    const x = -hs + 2 * hs * t
    const a = Math.abs(x) / hs
    const roll = Math.pow(smooth(0.72, 1.0, a), 1.3) * 1.2
    main.push({
      x: Math.sign(x) * hs * (a - smooth(0.8, 1.0, a) * 0.085),
      zLE: 2.1 - smooth(0.55, 1.0, a) * 0.02,
      y: RW_MAIN_Y + smooth(0.62, 1.0, a) * 0.062,
      chord: RW_CHORD - smooth(0.75, 1.0, a) * 0.044,
      aoa: 0.28,
      roll: Math.sign(x) * roll,
    })
  }
  parts.push(
    buildWingGeometry(main, {
      profileN: D.wingN,
      thickness: 0.09,
      camber: 0.115,
    }),
  )

  matte.push(
    bodyLoft(
      [
        { z: 2.166, hw: 0.024, yBot: 0.812, yTop: 0.848, nTop: 2.8, nBot: 2.8 },
        { z: 2.256, hw: 0.05, yBot: 0.832, yTop: 0.902, nTop: 3.6, nBot: 3.4 },
        { z: 2.36, hw: 0.048, yBot: 0.86, yTop: 0.926, nTop: 3.6, nBot: 3.4 },
        { z: 2.442, hw: 0.022, yBot: 0.89, yTop: 0.93, nTop: 2.8, nBot: 2.8 },
      ],
      D.extras ? 14 : 8,
      { tile: WEAVE.carbonMatte },
    ),
  )

  // BEAM WING — two elements, in two spans, either side of the crash structure.
  // At zLE 2.290 / y 0.404-0.492 it sits in clear air between the diffuser exit
  // and the main plane; the |x| = 0.132 split leaves the exhaust its own gap.
  for (const [y, chord, aoa] of [
    [0.352, 0.188, 0.34],
    [0.44, 0.15, 0.26],
  ]) {
    const n = Math.max(4, D.wingSteps - 6)
    for (const side of [-1, 1]) {
      const beam: WingStation[] = []
      for (let i = 0; i <= n; i++) {
        const t = i / n
        const x = side * (0.104 + t * 0.404)
        beam.push({ x, zLE: 2.29, y: y + Math.pow(t, 3) * 0.014, chord, aoa })
      }
      if (side < 0) beam.reverse()
      parts.push(
        buildWingGeometry(beam, {
          profileN: Math.max(4, D.wingN - 2),
          thickness: 0.08,
          camber: 0.1,
        }),
      )
    }
  }

  // ENDPLATES. Drawn in (z, y), extruded across X, then curled. The top edge
  // closes ~25 mm over the DRS flap's trailing edge (0.968), so the plate wraps
  // the wing rather than standing beside it.
  const outline: [number, number][] = [
    [2.01, 0.3],
    [2.33, 0.318],
    [2.52, 0.352],
    [2.56, 0.5],
    [2.566, 0.646],
    [2.562, 0.812],
    [2.546, 0.95],
    [2.506, 1.036],
    [2.36, 1.056],
    [2.16, 1.018],
    [2.04, 0.88],
    [2.006, 0.646],
    [1.998, 0.47],
  ]
  for (const side of [-1, 1]) {
    const g = plateGeometry(outline, 0.014, {
      curveSegments: D.extras ? 4 : 2,
      curl: (y, z) =>
        side *
        (smooth(2.3, 2.56, z) * smooth(0.84, 1.03, y) * 0.04 + // upper flick
          smooth(0.44, 0.32, y) * 0.02), // lower tuck
    })
    g.translate(side * hs, 0, 0)
    matte.push(matteUV(g))

    // LONGITUDINAL CREASE. A near-flat plate edge-on to the sky has no normal
    // break anywhere on it, so it silhouettes as one uniform slab. This rib runs
    // the full chord and splits the plate into an upper and a lower band.
    //
    // It sits at y = 0.50 because `livery.buildTeamDecals` pins the driver-number
    // panel to this face at y 0.570-0.740 / z 2.175-2.375.
    const rib = plateGeometry(
      [
        [2.014, 0.498],
        [2.548, 0.506],
        [2.548, 0.536],
        [2.014, 0.528],
      ],
      0.018,
      { curveSegments: 1 },
    )
    rib.translate(side * (hs + 0.014), 0, 0)
    matte.push(matteUV(rib))

    if (D.extras) {
      // Louvre bank: six gills raked back on the OUTBOARD face, above the crease.
      for (let i = 0; i < 6; i++) {
        const l = new THREE.BoxGeometry(0.03, 0.014, 0.12)
        l.rotateX(0.42)
        l.translate(side * (hs + 0.028), 0.716 + i * 0.058, 2.478 - i * 0.012)
        matte.push(matteUV(l))
      }
      const st: BladePathPoint[] = []
      for (let k = 0; k <= 3; k++) {
        const t = k / 3
        st.push({
          x: side * (hs - 0.02 - t * 0.014),
          z: 2.12 + t * 0.28,
          y0: 0.25,
          y1: 0.336 + t * 0.026,
        })
      }
      matte.push(bladeGeometry(st, 0.01))
    }
  }

  for (const side of [-1, 1]) {
    const p = plateGeometry(
      [
        [2.25, 0.47],
        [2.33, 0.47],
        [2.25, 0.752],
        [2.15, 0.842],
        [2.12, 0.834],
        [2.19, 0.712],
      ],
      0.026,
      { curveSegments: 2 },
    )
    p.translate(side * 0.098, 0, 0)
    matte.push(matteUV(p))
  }
  return { gloss: mergeGeometries(parts), matte: mergeGeometries(matte) }
}

export function buildDrsFlap(D: DetailSpec): THREE.BufferGeometry {
  const hs = 0.448
  const stations: WingStation[] = []
  for (let i = 0; i <= Math.max(6, D.wingSteps - 2); i++) {
    const n = Math.max(6, D.wingSteps - 2)
    const t = i / n
    const x = -hs + 2 * hs * t
    const a = Math.abs(x) / hs
    stations.push({
      x,
      zLE: 0,
      y: -Math.pow(a, 3) * 0.01,
      chord: 0.2 - Math.pow(a, 3) * 0.018,
      aoa: 0,
    })
  }
  const g = buildWingGeometry(stations, {
    profileN: D.wingN,
    thickness: 0.07,
    camber: 0.095,
  })
  // End fins so the flap does not read as a floating slab when it opens.
  const parts: THREE.BufferGeometry[] = [g]
  for (const side of [-1, 1]) {
    const f = new THREE.BoxGeometry(0.01, 0.052, 0.19)
    f.translate(side * (hs + 0.006), 0.004, 0.096)
    parts.push(glossUV(f))
  }
  return mergeGeometries(parts)
}

// HALO — teardrop hoop, central forward pylon, rear shoulder mounts.
//
// Three things make a halo read on screen:
//  1. HEIGHT: the hoop crown is y = 0.752 and its section tops out at 0.788; the
//     helmet crown is 0.839. Level the two and the halo eats the driver.
//  2. SECTION: a 34 x 60 mm teardrop. Swept with FRENET frames it twists with
//     the curve's torsion; swept with an up-locked frame the deep axis stays
//     vertical.
//  3. UV SCALE: raw loft UVs stretched the 5 mm weave into 100:1 bands.
// The spline lives in `livery.ts` because the coloured tip sleeve has to sit on
// exactly the same curve.
export function buildHalo(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const ring = haloCurve()
  const { geometry, sections } = sweepUpLocked(
    ring,
    haloProfile(D.extras ? 16 : 9),
    D.arc,
  )
  parts.push(
    loftUV(geometry, sections, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1]),
  )

  // ---- central forward pylon --- the most legible thing on the car in a front
  // three-quarter view, so it must read as a load path: a 210 mm chord narrowing
  // to 114 mm at the hoop, raked 17.6 deg, and BOTH joints faired.
  const PYL_Y0 = 0.56,
    PYL_Y1 = 0.762
  const PYL_Z0 = -0.7,
    PYL_Z1 = -0.764 // 64 mm over 202 mm of rise = 17.6 deg
  const rows: VerticalRow[] = []
  const steps = D.extras ? 8 : 3
  for (let k = 0; k <= steps; k++) {
    const t = k / steps
    rows.push({
      y: PYL_Y0 + t * (PYL_Y1 - PYL_Y0),
      ring: strutRing(
        D.extras ? 14 : 8,
        PYL_Z0 + t * (PYL_Z1 - PYL_Z0),
        0.21 - t * 0.096, // chord 210 -> 114 mm: the taper IS the load path
        0.056 - t * 0.026,
      ),
    })
  }
  parts.push(verticalLoft(rows))

  if (D.extras) {
    const fillet: VerticalRow[] = []
    const fsteps = D.extras ? 6 : 2
    for (let k = 0; k <= fsteps; k++) {
      const t = k / fsteps
      const flare = Math.pow(1 - t, 1.8)
      fillet.push({
        y: PYL_Y0 + t * 0.076,
        ring: strutRing(
          D.extras ? 14 : 8,
          PYL_Z0 - t * 0.024,
          0.21 + flare * 0.146,
          0.056 + flare * 0.086,
        ),
      })
    }
    parts.push(verticalLoft(fillet))

    // Top: a collar at the hoop joint so it is not a straight loft intersection.
    const collar = new THREE.SphereGeometry(0.038, 12, 8)
    collar.scale(0.66, 0.72, 1.5)
    collar.translate(0, 0.744, -0.756)
    parts.push(matteUV(collar))
  }

  for (const side of [-1, 1]) {
    const m = plateGeometry(
      [
        [0.132, 0.452],
        [0.284, 0.47],
        [0.286, 0.56],
        [0.18, 0.556],
        [0.126, 0.52],
      ],
      0.052,
      { curveSegments: 2 },
    )
    m.translate(side * 0.348, 0, 0)
    parts.push(matteUV(m))
    const boss = new THREE.CylinderGeometry(
      0.026,
      0.03,
      0.052,
      D.extras ? 12 : 6,
    )
    boss.rotateZ(Math.PI / 2)
    boss.translate(side * 0.348, 0.512, 0.216)
    parts.push(matteUV(boss))
  }
  return mergeGeometries(parts)
}
