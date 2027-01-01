import type { FormulaKit } from '../types'

import { mergeGeometries } from '../../../../../lib/models/geometry'
import {
  WEAVE,
  bladeGeometry,
  bodyLoft,
  bodySection,
  buildWingGeometry,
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
} from './geometry'
import {
  FW_HALF_SPAN,
  RW_CHORD,
  RW_HALF_SPAN,
  RW_MAIN_Y,
  type DetailSpec,
} from './spec'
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
  { z: 1.62, hw: 0.598, y: 0.074 },
  { z: 1.86, hw: 0.54, y: 0.104 },
  { z: 2.12, hw: 0.512, y: 0.15 },
  { z: 2.32, hw: 0.502, y: 0.19 },
  { z: 2.43, hw: 0.498, y: 0.206 },
]

export function buildFloor(D: DetailSpec): THREE.BufferGeometry {
  const cols = D.low ? 2 : D.extras ? 14 : 8
  const sections = FLOOR_ROWS.map((r) => {
    const pts: THREE.Vector3[] = []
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
  const uv = g.getAttribute('uv')
  const pos = g.getAttribute('position')
  const k = 1 / WEAVE.carbonMatte[0]
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, pos.getX(i) * k, pos.getZ(i) * k)
  uv.needsUpdate = true
  g.computeVertexNormals()
  return g
}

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
  const { strakes } = D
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
        const z = -1.63 + t * (0.76 + f * 0.18)
        const x =
          side * (0.18 + f * 0.07 + Math.pow(t, 1.5) * (0.36 + f * 0.19))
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
        y0: 0.05 - t * 0.006,
        y1: 0.24 + 0.15 * Math.sin(t * Math.PI * 0.72),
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
        y0: 0.05 - t * 0.006,
        y1: 0.23 + t * 0.07,
      })
    }
    parts.push(bladeGeometry(inner, 0.011))

    if (D.extras) {
      // Follow the outer blade exactly so the rolled edge stays seated.
      const edge = outer.map(({ x, z, y1 }) => ({
        x,
        z,
        y0: y1 - 0.012,
        y1: y1 + 0.004,
      }))
      parts.push(bladeGeometry(edge, 0.032))
    }
  }
  return mergeGeometries(parts)
}

export function buildFrontWing(
  D: DetailSpec,
  wing: FormulaKit['wing'],
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const hs = wing.span
  const elements = wing.elements.map(
    ([zLE, chord, y, aoa, from, arch, tipRise, taper]) => ({
      zLE,
      chord,
      y,
      aoa,
      from,
      arch,
      tipRise,
      taper,
    }),
  )
  const station = (e: (typeof elements)[number], x: number): WingStation => {
    const a = Math.abs(x) / hs
    const b = (Math.abs(x) - e.from) / (hs - e.from)
    const hump = Math.sin(Math.PI * a) ** 2
    return {
      x,
      zLE: e.zLE + wing.sweep * a ** 1.35 + wing.bow * hump,
      y: e.y + e.tipRise * a ** 2 + e.arch * hump,
      chord: e.chord * (1 - Math.max(0, b) ** 2.4 * e.taper),
      aoa: e.aoa * (1 + b * 0.15),
    }
  }
  for (const e of elements) {
    const steps = e.from ? D.wingSteps : D.wingSteps * 2
    const spans =
      e.from > 0
        ? [
            [-hs, -e.from],
            [e.from, hs],
          ]
        : [[-hs, hs]]
    for (const [x0, x1] of spans) {
      const stations: WingStation[] = []
      for (let i = 0; i <= steps; i++)
        stations.push(station(e, x0 + (x1 - x0) * (i / steps)))
      parts.push(
        buildWingGeometry(stations, {
          profileN: D.wingN,
          thickness: 0.058,
          camber: 0.072,
          tile: WEAVE.carbonMatte,
          nose: 2.05,
          te: 0.026,
          teChamfer: 0.02,
        }),
      )
    }
  }

  const tip = station(elements[0], hs)
  const leadingEdge = tip.zLE
  for (const side of [-1, 1]) {
    const plate = plateGeometry(wing.endplate, 0.014, {
      bevel: D.extras ? 0.22 : D.low ? 0 : 0.15,
      bevelSegments: D.extras ? 3 : 1,
    })
    plate.translate(side * hs, 0, leadingEdge)
    parts.push(matteUV(plate))

    // A low outboard wing runs from the partition to the foot of the tip fence.
    const outer: WingStation[] = []
    const steps = D.low ? 1 : D.extras ? 8 : 4
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      outer.push({
        x: side * (hs + t * (FW_HALF_SPAN - hs)),
        zLE: leadingEdge + t * 0.068,
        chord: 0.55 - t * 0.112,
        y: THREE.MathUtils.lerp(tip.y, 0.057, t),
        aoa: 0.035 + t * 0.046,
      })
    }
    if (side < 0) outer.reverse()
    parts.push(
      buildWingGeometry(outer, {
        profileN: D.wingN,
        thickness: 0.042,
        camber: 0.045,
        tile: WEAVE.carbonMatte,
      }),
    )

    const fence = plateGeometry(
      [
        [0.064, 0.033],
        [0.51, 0.033],
        [0.51, 0.1 + wing.outerRise],
        [0.42, 0.106 + wing.outerRise],
        [0.2, 0.094],
        [0.064, 0.076],
      ],
      0.012,
      { bevel: D.low ? 0 : 0.15 },
    )
    fence.translate(side * FW_HALF_SPAN, 0, leadingEdge)
    parts.push(matteUV(fence))
  }

  for (const x of wing.pylons) {
    const base = station(elements[0], x)
    const rows: VerticalRow[] = []
    const steps = D.low ? 1 : D.extras ? 5 : 2
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      rows.push({
        y: THREE.MathUtils.lerp(base.y + 0.01, 0.17, t),
        ring: strutRing(
          D.extras ? 12 : 8,
          base.zLE + 0.142 + t * 0.076,
          0.168 - t * 0.022,
          (wing.pylons.length === 1 ? 0.078 : 0.032) - t * 0.006,
        ),
      })
    }
    const p = verticalLoft(rows)
    p.translate(x, 0, 0)
    parts.push(p)
  }
  return mergeGeometries(parts)
}

export function buildRearWing(
  D: DetailSpec,
  wing: FormulaKit['rearWing'],
): {
  gloss: THREE.BufferGeometry
  matte: THREE.BufferGeometry
  endplates: THREE.BufferGeometry
} {
  const parts: THREE.BufferGeometry[] = []
  const matte: THREE.BufferGeometry[] = []
  const endplates: THREE.BufferGeometry[] = []
  const hs = RW_HALF_SPAN

  const main: WingStation[] = []
  for (let i = 0; i <= D.wingSteps; i++) {
    const t = i / D.wingSteps
    const x = -hs + 2 * hs * t
    const a = Math.abs(x) / hs
    main.push({
      x,
      zLE: 2.1 - smooth(0.55, 1.0, a) * 0.02,
      y: RW_MAIN_Y + smooth(0.32, 1.0, a) * wing.rise,
      chord: RW_CHORD - smooth(0.75, 1.0, a) * 0.018,
      aoa: 0.28,
    })
  }
  parts.push(
    buildWingGeometry(main, {
      profileN: D.wingN,
      thickness: 0.09,
      camber: 0.115,
    }),
  )

  if (D.low) {
    parts.push(
      new THREE.BoxGeometry(2 * hs, 0.024, 0.19)
        .rotateX(-0.3)
        .translate(0, 0.39, 2.38),
    )
  } else {
    matte.push(
      bodyLoft(
        [
          {
            z: 2.166,
            hw: 0.024,
            yBot: 0.812,
            yTop: 0.848,
            nTop: 2.8,
            nBot: 2.8,
          },
          {
            z: 2.256,
            hw: 0.05,
            yBot: 0.832,
            yTop: 0.902,
            nTop: 3.6,
            nBot: 3.4,
          },
          { z: 2.36, hw: 0.048, yBot: 0.86, yTop: 0.926, nTop: 3.6, nBot: 3.4 },
          { z: 2.4, hw: 0.022, yBot: 0.89, yTop: 0.93, nTop: 2.8, nBot: 2.8 },
        ],
        D.extras ? 14 : 8,
        { tile: WEAVE.carbonMatte },
      ),
    )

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
  }
  const outline: [number, number][] = [
    [2.01, 0.3],
    [2.33, 0.318],
    [2.52, 0.352],
    [2.56, 0.5],
    [2.566, 0.646],
    [2.562, 0.812],
    [2.546, 0.95],
    ...wing.crown,
    [2.04, 0.88],
    [2.006, 0.646],
    [1.998, 0.47],
  ]
  for (const side of [-1, 1]) {
    const g = plateGeometry(outline, 0.014, {
      bevel: D.low ? 0 : 0.4,
      bevelSegments: D.extras ? 3 : 1,
      curveSegments: D.extras ? 4 : 2,
      curl: (y, z) =>
        side *
        (smooth(2.3, 2.56, z) * smooth(0.84, 1.03, y) * 0.04 + // upper flick
          smooth(0.44, 0.32, y) * 0.02), // lower tuck
    })
    g.translate(side * hs, 0, 0)
    // Split the outer cap from the inner cap and bevel.
    const cap = g.groups[0]
    const normal = g.getAttribute('normal')
    const outerIndices: number[] = []
    const carbonIndices: number[] = []
    for (let i = 0; i < normal.count; i += 3) {
      const isOuter = i < cap.start + cap.count && normal.getX(i) * side > 0
      const indices = isOuter ? outerIndices : carbonIndices
      indices.push(i, i + 1, i + 2)
    }
    const outer = g.clone().setIndex(outerIndices)
    const pos = outer.getAttribute('position')
    const uv = outer.getAttribute('uv')
    for (const i of outerIndices) {
      const u = 0.5 - side * (pos.getZ(i) - 2.282) / 0.58
      const v = (1.07 - pos.getY(i)) / 0.77
      uv.setXY(i, u, 0.52 + 0.46 * v)
    }
    endplates.push(outer)
    matte.push(matteUV(g.setIndex(carbonIndices)))

    if (D.low) continue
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
      for (let i = 0; i < wing.louvres; i++) {
        const l = new THREE.BoxGeometry(0.03, 0.014, 0.12)
        l.rotateX(0.42)
        l.translate(side * (hs + 0.014), 0.694 + i * 0.056, 2.478 - i * 0.012)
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
      { curveSegments: 2, bevel: D.low ? 0 : 0.4 },
    )
    p.translate(side * 0.098, 0, 0)
    matte.push(matteUV(p))
  }
  return {
    gloss: mergeGeometries(parts),
    matte: mergeGeometries(matte),
    endplates: mergeGeometries(endplates),
  }
}

export function buildDrsFlap(D: DetailSpec): THREE.BufferGeometry {
  const hs = 0.448
  const chord = 0.17
  const paintUV = (g: THREE.BufferGeometry) => {
    const pos = g.getAttribute('position')
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, 0.5 + pos.getX(i) / 0.93, 0.02 + 0.46 * pos.getZ(i) / chord)
    }
    return g
  }
  if (D.low)
    return paintUV(
      new THREE.BoxGeometry(2 * hs, 0.02, chord).translate(0, 0, chord / 2),
    )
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
      chord: chord - Math.pow(a, 3) * 0.018,
      aoa: 0,
    })
  }
  const g = buildWingGeometry(stations, {
    profileN: D.wingN,
    thickness: 0.07,
    camber: 0.095,
  })
  const parts: THREE.BufferGeometry[] = [g]
  for (const side of [-1, 1]) {
    const f = new THREE.BoxGeometry(0.01, 0.052, chord - 0.01)
    f.translate(side * (hs + 0.006), 0.004, chord / 2)
    parts.push(f)
  }
  return paintUV(mergeGeometries(parts))
}
