import type { FormulaKit } from '../types'

import { loft, mergeGeometries } from '../../../../../lib/three/geometry'
import {
  WEAVE,
  bladeGeometry,
  bodyLoft,
  plateGeometry,
  bodySection,
  bodyUV,
  loftUV,
  matteUV,
  metricUV,
  sectionOffset,
  stationAt,
  refineStations,
  type BladePathPoint,
  type PodStation,
  type Station,
} from './geometry'
import type { DetailSpec } from './spec'
import { bodyU } from '../livery/constants'
import * as THREE from 'three'

const noseJoint: Station[] = [
  { z: -1.54, hw: 0.242, yBot: 0.178, yTop: 0.5, nTop: 3.4, nBot: 3.0 },
  { z: -1.34, hw: 0.262, yBot: 0.184, yTop: 0.545, nTop: 3.5, nBot: 3.0 },
]

const TUB: Station[] = [
  { z: -1.36, hw: 0.258, yBot: 0.184, yTop: 0.542, nTop: 3.5, nBot: 3.0 },
  { z: -1.12, hw: 0.3, yBot: 0.132, yTop: 0.572, nTop: 3.7, nBot: 3.2 },
  { z: -0.82, hw: 0.338, yBot: 0.098, yTop: 0.594, nTop: 4.0, nBot: 3.4 },
  { z: -0.5, hw: 0.362, yBot: 0.078, yTop: 0.606, nTop: 4.2, nBot: 3.6 },
  { z: -0.18, hw: 0.376, yBot: 0.068, yTop: 0.616, nTop: 4.4, nBot: 3.8 },
  { z: 0.12, hw: 0.378, yBot: 0.064, yTop: 0.624, nTop: 4.4, nBot: 3.8 },
  { z: 0.4, hw: 0.36, yBot: 0.064, yTop: 0.634, nTop: 4.2, nBot: 3.6 },
  { z: 0.62, hw: 0.328, yBot: 0.068, yTop: 0.636, nTop: 4.0, nBot: 3.4 },
]

const coverFront: Station[] = [
  { z: -0.09, hw: 0.072, yBot: 0.6, yTop: 0.975, nTop: 2.6, nBot: 3.0 },
  { z: 0.06, hw: 0.116, yBot: 0.545, yTop: 0.995, nTop: 3.0, nBot: 3.4 },
]
const coverTail: Station[] = [
  { z: 2.26, hw: 0.06, yBot: 0.306, yTop: 0.474, nTop: 2.6, nBot: 2.5 },
  { z: 2.44, hw: 0.042, yBot: 0.32, yTop: 0.428, nTop: 2.4, nBot: 2.4 },
]

const podTail: PodStation[] = [
  {
    z: 1.82,
    x: 0.11,
    hw: 0.052,
    yBot: 0.2,
    yTop: 0.314,
    nTop: 2.8,
    nBot: 2.8,
    waist: 0.85,
    crown: 0.004,
    crownPow: 1.7,
  },
  {
    z: 1.868,
    x: 0.092,
    hw: 0.005,
    yBot: 0.25,
    yTop: 0.262,
    nTop: 2.6,
    nBot: 2.6,
    crown: 0,
  },
]

export function bodySpec(detail: DetailSpec, kit: FormulaKit) {
  const sample = <T extends Station>(rows: T[]) =>
    detail.extras ? refineStations(rows) : rows
  const nose: Station[] = [
    ...kit.nose.map(([z, hw, yBot, yTop, nTop]) => ({
      z,
      hw,
      yBot,
      yTop,
      nTop,
      nBot: nTop + 0.5,
      waist: 0.82,
      waistPow: 1.25,
    })),
    ...noseJoint,
  ]
  const pod: PodStation[] = [
    ...kit.pod.map(([z, inside, outside, yBot, yTop, waist, crown]) => ({
      z,
      x: (inside + outside) / 2,
      hw: (outside - inside) / 2,
      yBot,
      yTop,
      waist,
      crown,
      nTop: kit.inlet === 'vertical' ? 3.1 : 4.6,
      nBot: 3.6,
      waistPow: 1.22,
      crownPow: 1.8,
    })),
    ...podTail,
  ]
  const cover: Station[] = [
    ...coverFront,
    ...kit.cover.map(([z, hw, yBot, yTop]) => ({
      z,
      hw,
      yBot,
      yTop,
      nTop: 2.8,
      nBot: 3.4,
    })),
    ...coverTail,
  ]
  return {
    ...detail,
    kit,
    nose: sample(nose),
    cover: sample(cover),
    pod: sample(pod),
    tub: sample(TUB),
  }
}
export type BodySpec = ReturnType<typeof bodySpec>

export function buildFin(kit: FormulaKit) {
  const fin = plateGeometry(kit.fin, 0.013, { bevel: 0.18 })
  const uv = fin.getAttribute('uv')
  const position = fin.getAttribute('position')
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      bodyU(position.getZ(i)),
      0.19 + (position.getY(i) - 0.6) * 0.115,
    )
  }
  return fin
}

export function buildNose(D: BodySpec): THREE.BufferGeometry {
  return bodyUV(bodyLoft(D.nose, D.ring))
}

export function buildNoseChamfer(D: BodySpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const steps = D.extras ? 14 : 6
  for (const side of [-1, 1]) {
    const path: BladePathPoint[] = []
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const z = -3.178 + t * 1.298
      const st = stationAt(D.nose, z)
      const y = (st.yTop + st.yBot) * 0.5

      const fade =
        Math.sin(Math.min(1, 0.55 + t / 0.05) * Math.PI * 0.5) *
        Math.sin(Math.min(1, (1 - t) / 0.22) * Math.PI * 0.5)
      path.push({
        x: side * (st.hw + 0.003),
        z,
        y0: y - 0.013 * fade - 0.003,
        y1: y + 0.007 * fade + 0.003,
      })
    }
    const g = bladeGeometry(path, 0.012)
    const uv = g.getAttribute('uv')
    const pos = g.getAttribute('position')
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, bodyU(pos.getZ(i)), side > 0 ? 0.004 : 0.496)
    uv.needsUpdate = true
    parts.push(g)
  }
  return mergeGeometries(parts)
}

export function buildEngineCover(D: BodySpec): THREE.BufferGeometry {
  return bodyUV(bodyLoft(D.cover, D.ring))
}

// Leave the front ring open for the inlet lip.
export function buildSidepod(side: number, D: BodySpec): THREE.BufferGeometry {
  const stations = D.pod.map((s) => ({ ...s, x: side * s.x }))
  return bodyUV(bodyLoft(stations, D.ring, { caps: false }))
}

function podUnderArc(count: number, o: Station, grow: number): THREE.Vector3[] {
  const { z, x = 0, yTop, yBot } = o
  const cy = (yTop + yBot) * 0.5
  const A0 = Math.PI * 1.06,
    A1 = Math.PI * 1.94
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= count; i++) {
    const { px, py } = sectionOffset(o, A0 + (A1 - A0) * (i / count))
    const l = Math.hypot(px, py) || 1
    pts.push(
      new THREE.Vector3(x + px + (px / l) * grow, cy + py + (py / l) * grow, z),
    )
  }
  return pts
}

export function skinPoint(
  st: Station,
  side: number,
  a: number,
): { x: number; y: number } {
  const cy = (st.yTop + st.yBot) * 0.5
  const { px, py } = sectionOffset(st, a)
  return { x: side * ((st.x ?? 0) + px), y: cy + py }
}

export function buildPodShroud(
  side: number,
  D: BodySpec,
): THREE.BufferGeometry {
  const n = D.extras ? 12 : 6
  const sections = D.pod
    .slice(0, D.pod.length - 1)
    .map((s) => podUnderArc(n, { ...s, x: side * s.x }, 0.005))
  const g = loft(sections, { closed: false, caps: false })
  g.computeVertexNormals()
  return loftUV(g, sections, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1], false)
}

export function buildPodRampLip(
  side: number,
  D: BodySpec,
): THREE.BufferGeometry {
  const surfaceAt = (st: Station, f: number): { x: number; y: number } => {
    const cy = (st.yTop + st.yBot) * 0.5
    const c = Math.pow(f, (st.nTop ?? 3.4) / 2)
    const a = Math.acos(THREE.MathUtils.clamp(c, -1, 1))
    return { x: side * (st.x! + f * st.hw), y: cy + sectionOffset(st, a).py }
  }
  const parts: THREE.BufferGeometry[] = []
  const steps = D.extras ? 12 : 6
  const ramp: BladePathPoint[] = []
  for (let k = 0; k <= steps; k++) {
    const t = k / steps
    const z = THREE.MathUtils.lerp(D.pod[0].z + 0.09, 1.18, t)
    const st = stationAt(D.pod, z)
    const p = surfaceAt(st, 0.9)
    const fade =
      Math.sin(Math.min(1, t / 0.1) * Math.PI * 0.5) *
      Math.sin(Math.min(1, (1 - t) / 0.16) * Math.PI * 0.5)
    const h = 0.01 + fade * 0.026
    ramp.push({ x: p.x, z, y0: p.y - 0.02, y1: p.y + h })
  }
  parts.push(bladeGeometry(ramp, 0.013))

  const crease: BladePathPoint[] = []
  for (let k = 0; k <= steps; k++) {
    const t = k / steps
    const z = THREE.MathUtils.lerp(D.pod[0].z + 0.04, 1.34, t)
    const st = stationAt(D.pod, z)
    const fade =
      Math.sin(Math.min(1, t / 0.09) * Math.PI * 0.5) *
      Math.sin(Math.min(1, (1 - t) / 0.14) * Math.PI * 0.5)
    const y = (st.yTop + st.yBot) * 0.5
    crease.push({
      x: side * (st.x! + st.hw + 0.004),
      z,
      y0: y - 0.026 * fade - 0.004,
      y1: y + 0.01 * fade + 0.004,
    })
  }
  parts.push(bladeGeometry(crease, 0.015))
  return mergeGeometries(parts)
}

// Reverse the section order so the duct normals face inward.
function buildInletThroat(
  sections: Station[],
  ring: number,
): THREE.BufferGeometry {
  const rings = sections.map((s) => bodySection(ring, s)).reverse()
  const g = loft(rings, { closed: true, caps: false })
  g.computeVertexNormals()
  return g
}

export function buildSidepodInlet(
  side: number,
  D: BodySpec,
): THREE.BufferGeometry {
  const ring = D.ring
  const parts: THREE.BufferGeometry[] = []
  const skin: Station = { ...D.pod[0], x: side * D.pod[0].x }
  const inlet = D.kit.inlet
  const mouth: Station = {
    ...skin,
    z: skin.z - 0.022,
    hw: skin.hw - 0.014,
    yBot: skin.yBot + 0.014,
    yTop: skin.yTop - 0.016,
    crown: 0,
    waist: 0.91,
    nTop: inlet === 'vertical' ? 2.5 : 5.4,
    nBot: 4,
  }

  const lip = loft([bodySection(ring, mouth), bodySection(ring, skin)], {
    closed: true,
    caps: false,
  })
  lip.computeVertexNormals()
  parts.push(metricUV(lip, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1]))

  const center = (mouth.yTop + mouth.yBot) / 2
  const height = mouth.yTop - mouth.yBot
  const throat = [0, 0.18, 0.48, 0.8, 1].map((t) => {
    const depth = mouth.z + t * 0.32
    const st = stationAt(D.pod, depth)
    const y = THREE.MathUtils.lerp(center, (st.yTop + st.yBot) / 2, t)
    const scale = 1 - t * t * 0.98
    return {
      ...mouth,
      z: depth,
      x: side * THREE.MathUtils.lerp(skin.x!, st.x!, t),
      hw: mouth.hw * scale,
      yBot: y - (height * scale) / 2,
      yTop: y + (height * scale) / 2,
    }
  })
  parts.push(buildInletThroat(throat, ring))

  if (inlet === 'split' || inlet === 'vertical') {
    const vertical = inlet === 'split'
    const vane = new THREE.BoxGeometry(
      vertical ? 0.012 : mouth.hw * 2,
      vertical ? height : 0.014,
      0.12,
    )
    vane.translate(skin.x!, center, skin.z + 0.028)
    parts.push(matteUV(vane))
  }
  if (inlet !== 'vertical') {
    const upper = inlet === 'overbite'
    const length = upper ? 0.19 : inlet === 'split' ? 0.084 : 0.148
    const shelf = new THREE.BoxGeometry(skin.hw * 2, 0.015, length)
    shelf.rotateX(upper ? 0.12 : -0.1)
    shelf.translate(
      skin.x!,
      upper ? skin.yTop - 0.007 : skin.yBot + 0.007,
      skin.z - length / 2 + 0.018,
    )
    parts.push(matteUV(shelf))
  }
  return mergeGeometries(parts)
}

export function buildScoop(kit: FormulaKit, ring: number) {
  const [hw, h, n] = kit.airbox
  const lip = {
    z: -0.027,
    hw,
    yBot: 1.114 - h,
    yTop: 1.114,
    nTop: n,
    nBot: 2.4,
  }
  const inside = {
    ...lip,
    z: -0.033,
    hw: hw - 0.016,
    yTop: lip.yTop - 0.014,
    yBot: lip.yBot + 0.014,
  }
  const shell = bodyUV(
    bodyLoft(
      [
        inside,
        lip,
        { ...lip, z: 0.078, hw: hw + 0.006, yBot: 0.893, yTop: 1.13 },
        { ...lip, z: 0.243, hw: hw * 0.94, yBot: 0.907, yTop: 1.111 },
        { ...lip, z: 0.462, hw: hw * 0.6, yBot: 0.87, yTop: 1.001 },
      ],
      ring,
      { caps: false },
    ),
  )
  const duct = buildInletThroat(
    [
      inside,
      { ...inside, z: 0.048, hw: inside.hw * 0.86 },
      { ...inside, z: 0.142, hw: 0.004, yBot: 1.03, yTop: 1.035 },
    ],
    ring,
  )
  const stem = new THREE.BoxGeometry(0.039, 0.081, 0.072)
  stem.translate(0, 1.151, 0.122)
  const camera = new THREE.CapsuleGeometry(0.026, 0.176, 3, 10)
  camera.rotateZ(Math.PI / 2)
  camera.translate(0, 1.19, 0.119)
  return {
    shell,
    trim: mergeGeometries([matteUV(duct), matteUV(stem), matteUV(camera)]),
  }
}

export function buildHoopInlets(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    parts.push(
      buildInletThroat(
        [
          {
            z: -0.04,
            x: side * 0.104,
            hw: 0.034,
            yBot: 0.7,
            yTop: 0.82,
            nTop: 3.0,
            nBot: 3.0,
          },
          {
            z: 0.12,
            x: side * 0.108,
            hw: 0.024,
            yBot: 0.716,
            yTop: 0.796,
            nTop: 2.6,
            nBot: 2.6,
          },
        ],
        Math.max(8, D.ring >> 2),
      ),
    )
  }
  return mergeGeometries(parts)
}
