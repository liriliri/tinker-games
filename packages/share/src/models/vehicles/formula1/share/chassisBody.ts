/**
 * The bodywork: nose, monocoque, engine cover, sidepods and their inlets.
 *
 * BODY-UV (shared with the livery and materials): u = nose to tail, v = around the ring - 0 right, 0.25 top, 0.50 left, 0.75 floor.
 */

import { loft, mergeGeometries } from '../../../../lib/three/geometry'
import {
  WEAVE,
  bladeGeometry,
  bodyLoft,
  bodySection,
  bodyUV,
  loftUV,
  matteUV,
  metricUV,
  sectionOffset,
  stationAt,
  type BladePathPoint,
  type PodStation,
  type Station,
} from './chassisGeometry'
import type { DetailSpec } from './chassisSpec'
import { bodyU } from './liveryConstants'
import * as THREE from 'three'

// **AND THE TIP SECTION IS A TRAPEZOID, NOT A CIRCLE.** `hw` 0.130 (260 mm
// across the widest line), `nTop`/`nBot` 4.4/5.6 (high = square), and `waist` 0.70
// with `waistPow` 0.9 pinching the LOWER half to 0.70 of full width almost
// linearly in the ring angle — a chamfered side: 260 mm at the shoulder, 182 mm
// at the keel. (`waistPow` 1.8 would round it back off.)
// `bodyLoft(..., {caps:true})` fans the first ring into a flat blunt end face, so
// the tip terminates in a squared-off plate, not a point.
export const NOSE: Station[] = [
  {
    z: -3.18,
    hw: 0.13,
    yBot: 0.148,
    yTop: 0.252,
    nTop: 4.4,
    nBot: 5.6,
    waist: 0.7,
    waistPow: 0.9,
  },
  {
    z: -3.084,
    hw: 0.134,
    yBot: 0.147,
    yTop: 0.262,
    nTop: 4.2,
    nBot: 5.2,
    waist: 0.72,
    waistPow: 0.9,
  },
  {
    z: -2.9,
    hw: 0.144,
    yBot: 0.149,
    yTop: 0.294,
    nTop: 3.9,
    nBot: 4.5,
    waist: 0.76,
    waistPow: 1.0,
  },
  {
    z: -2.68,
    hw: 0.156,
    yBot: 0.153,
    yTop: 0.33,
    nTop: 3.6,
    nBot: 3.9,
    waist: 0.82,
    waistPow: 1.2,
  },
  {
    z: -2.38,
    hw: 0.174,
    yBot: 0.158,
    yTop: 0.368,
    nTop: 3.4,
    nBot: 3.3,
    waist: 0.88,
    waistPow: 1.4,
  },
  {
    z: -2.06,
    hw: 0.196,
    yBot: 0.165,
    yTop: 0.408,
    nTop: 3.3,
    nBot: 3.0,
    waist: 0.94,
    waistPow: 1.6,
  },
  { z: -1.78, hw: 0.22, yBot: 0.172, yTop: 0.452, nTop: 3.3, nBot: 2.9 },
  { z: -1.54, hw: 0.242, yBot: 0.178, yTop: 0.5, nTop: 3.4, nBot: 3.0 },
  { z: -1.34, hw: 0.262, yBot: 0.184, yTop: 0.545, nTop: 3.5, nBot: 3.0 },
]

export const TUB: Station[] = [
  { z: -1.36, hw: 0.258, yBot: 0.184, yTop: 0.542, nTop: 3.5, nBot: 3.0 },
  { z: -1.12, hw: 0.3, yBot: 0.132, yTop: 0.572, nTop: 3.7, nBot: 3.2 },
  { z: -0.82, hw: 0.338, yBot: 0.098, yTop: 0.594, nTop: 4.0, nBot: 3.4 },
  { z: -0.5, hw: 0.362, yBot: 0.078, yTop: 0.606, nTop: 4.2, nBot: 3.6 },
  { z: -0.18, hw: 0.376, yBot: 0.068, yTop: 0.616, nTop: 4.4, nBot: 3.8 },
  { z: 0.12, hw: 0.378, yBot: 0.064, yTop: 0.624, nTop: 4.4, nBot: 3.8 },
  { z: 0.4, hw: 0.36, yBot: 0.064, yTop: 0.634, nTop: 4.2, nBot: 3.6 },
  { z: 0.62, hw: 0.328, yBot: 0.068, yTop: 0.636, nTop: 4.0, nBot: 3.4 },
]

export const COVER: Station[] = [
  { z: -0.09, hw: 0.072, yBot: 0.6, yTop: 0.975, nTop: 2.6, nBot: 3.0 },
  { z: 0.06, hw: 0.116, yBot: 0.545, yTop: 0.995, nTop: 3.0, nBot: 3.4 },
  { z: 0.22, hw: 0.156, yBot: 0.48, yTop: 0.988, nTop: 3.4, nBot: 3.6 },
  { z: 0.46, hw: 0.184, yBot: 0.415, yTop: 0.946, nTop: 3.6, nBot: 3.6 },
  { z: 0.76, hw: 0.192, yBot: 0.362, yTop: 0.874, nTop: 3.6, nBot: 3.4 },
  { z: 1.08, hw: 0.176, yBot: 0.33, yTop: 0.79, nTop: 3.4, nBot: 3.2 },
  { z: 1.4, hw: 0.146, yBot: 0.312, yTop: 0.706, nTop: 3.2, nBot: 3.0 },
  { z: 1.72, hw: 0.112, yBot: 0.302, yTop: 0.618, nTop: 3.0, nBot: 2.8 },
  { z: 2.02, hw: 0.082, yBot: 0.3, yTop: 0.534, nTop: 2.8, nBot: 2.6 },
  { z: 2.26, hw: 0.06, yBot: 0.306, yTop: 0.474, nTop: 2.6, nBot: 2.5 },
  { z: 2.44, hw: 0.042, yBot: 0.32, yTop: 0.428, nTop: 2.4, nBot: 2.4 },
]

// Sidepod: letterbox inlet, maximum volume over the front of the floor, then a
// hard coke-bottle taper. `waist` is the undercut — the lower half tucks in
// over the floor's venturi inlet.
//
// THE FLANK CARRIES ITS ENVIRONMENT GRADIENT ONLY WHERE ITS NORMAL SWEEPS.
// `crown` is the downwash ramp (see `sectionOffset`) and `waistPow` ~1.15 starts
// the undercut at the widest line. Measured on the right flank at z = 0 (normal
// angle from +Y): 22 deg at y 0.440, 47 deg at 0.400, 90 deg at 0.331 (widest
// line), 103 deg at 0.300 (undercut started).
export const POD: PodStation[] = [
  {
    z: -0.895,
    x: 0.572,
    hw: 0.116,
    yBot: 0.252,
    yTop: 0.41,
    nTop: 4.6,
    nBot: 4.0,
    waist: 0.62,
    waistPow: 1.5,
    crown: 0.014,
    crownPow: 1.7,
  },
  {
    z: -0.72,
    x: 0.59,
    hw: 0.166,
    yBot: 0.222,
    yTop: 0.444,
    nTop: 4.8,
    nBot: 4.0,
    waist: 0.52,
    waistPow: 1.35,
    crown: 0.03,
    crownPow: 1.7,
  },
  {
    z: -0.4,
    x: 0.578,
    hw: 0.232,
    yBot: 0.188,
    yTop: 0.478,
    nTop: 4.8,
    nBot: 3.8,
    waist: 0.42,
    waistPow: 1.2,
    crown: 0.048,
    crownPow: 1.7,
  },
  {
    z: 0.0,
    x: 0.546,
    hw: 0.276,
    yBot: 0.17,
    yTop: 0.492,
    nTop: 4.6,
    nBot: 3.6,
    waist: 0.36,
    waistPow: 1.12,
    crown: 0.058,
    crownPow: 1.7,
  },
  {
    z: 0.4,
    x: 0.502,
    hw: 0.288,
    yBot: 0.16,
    yTop: 0.488,
    nTop: 4.5,
    nBot: 3.6,
    waist: 0.35,
    waistPow: 1.12,
    crown: 0.06,
    crownPow: 1.7,
  },
  {
    z: 0.8,
    x: 0.438,
    hw: 0.272,
    yBot: 0.156,
    yTop: 0.466,
    nTop: 4.4,
    nBot: 3.6,
    waist: 0.38,
    waistPow: 1.2,
    crown: 0.056,
    crownPow: 1.7,
  },
  {
    z: 1.15,
    x: 0.356,
    hw: 0.226,
    yBot: 0.156,
    yTop: 0.432,
    nTop: 4.2,
    nBot: 3.4,
    waist: 0.44,
    waistPow: 1.35,
    crown: 0.044,
    crownPow: 1.7,
  },
  {
    z: 1.45,
    x: 0.264,
    hw: 0.166,
    yBot: 0.162,
    yTop: 0.394,
    nTop: 3.8,
    nBot: 3.2,
    waist: 0.54,
    waistPow: 1.5,
    crown: 0.028,
    crownPow: 1.7,
  },
  {
    z: 1.7,
    x: 0.172,
    hw: 0.1,
    yBot: 0.176,
    yTop: 0.35,
    nTop: 3.2,
    nBot: 3.0,
    waist: 0.7,
    waistPow: 1.7,
    crown: 0.012,
    crownPow: 1.7,
  },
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
  // Tail closer. The pod is lofted with `caps: false` so that its FRONT is an
  // open ring the inlet is seen through; this near-degenerate station seals the
  // other end. crown MUST be 0 here: `stationAt` carries a missing key forward,
  // and a 4 mm crown on a 6 mm half-height section folds the ring below its own
  // widest line.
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

// Body parts

export function buildNose(D: DetailSpec): THREE.BufferGeometry {
  return bodyUV(bodyLoft(NOSE, D.ring))
}

// The nose's lower chamfer ridge — the hard line where the flat top deck breaks
// into the raked side of the tip trapezoid.
//
// The `waist` taper in `NOSE` puts the geometry there, but `computeVertexNormals`
// smooths straight across it, so there is no normal discontinuity for a highlight
// to break on: a 12 mm rib sitting ON the widest line, which a superellipse
// places exactly at (yTop+yBot)/2.
//
// PAINT bucket, not carbon — a satin-carbon rib would draw a grey pinstripe
// down the livery. Re-unwrapped into BODY-UV at v = 0 / 0.5.
export function buildNoseChamfer(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const steps = D.extras ? 14 : 6
  for (const side of [-1, 1]) {
    const path: BladePathPoint[] = []
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const z = -3.178 + t * 1.298
      const st = stationAt(NOSE, z)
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
    // BODY-UV: u from z, v pinned to the flank the rib is on (0 right, 0.5 left).
    const uv = g.getAttribute('uv')
    const pos = g.getAttribute('position')
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, bodyU(pos.getZ(i)), side > 0 ? 0.004 : 0.496)
    uv.needsUpdate = true
    parts.push(g)
  }
  return mergeGeometries(parts)
}

export function buildTub(D: DetailSpec): THREE.BufferGeometry {
  return bodyUV(bodyLoft(TUB, D.ring))
}

export function buildEngineCover(D: DetailSpec): THREE.BufferGeometry {
  return bodyUV(bodyLoft(COVER, D.ring))
}

export function buildSidepod(
  side: number,
  D: DetailSpec,
): THREE.BufferGeometry {
  const stations = POD.map((s) => ({ ...s, x: side * s.x }))
  // NO FRONT CAP. `buildSidepodInlet` supplies the chamfered lip that seals the ring.
  return bodyUV(bodyLoft(stations, D.ring, { caps: false }))
}

// The lower surface of a sidepod as an open ribbon, offset 5 mm outward.
//
// BARE CARBON, not paint: `paint` runs `envMapIntensity 1.45` with a full
// clearcoat lobe, so a downward-facing concave surface in it collects the whole
// lower hemisphere and comes out LIGHTER than the flank above it.
function podUnderArc(count: number, o: Station, grow: number): THREE.Vector3[] {
  const { z, x = 0, yTop, yBot } = o
  const cy = (yTop + yBot) * 0.5
  // 1.06pi, not 1.13pi: the undercut starts AT the widest line (see POD's waistPow).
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

// A point on a station's outer skin at ring angle `a` (0 = the widest point).
// Place louvres and gills ON the skin, not at a fraction of `hw`.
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
  D: DetailSpec,
): THREE.BufferGeometry {
  const n = D.extras ? 12 : 6
  // NOTE the left pod is a TRANSLATE of the right one, not a mirror: the winding
  // is identical on both sides and must NOT be reversed.
  const sections = POD.slice(0, POD.length - 1).map((s) =>
    podUnderArc(n, { ...s, x: side * s.x }, 0.005),
  )
  const g = loft(sections, { closed: false, caps: false })
  g.computeVertexNormals()
  return loftUV(g, sections, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1], false)
}

// The hard carbon lip along the top outboard edge of the sidepod. A tighter
// `nTop` does NOT give a crease — `computeVertexNormals` smooths across the
// shoulder anyway — so the lip is physical, to give a highlight a break on.
export function buildPodRampLip(
  side: number,
  D: DetailSpec,
): THREE.BufferGeometry {
  // The point on the upper superellipse at |px| = f * hw. `f` is unsigned and the
  // side is applied to the whole (centre + offset). This must evaluate the SAME
  // surface `bodySection` builds, crown and all.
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
    const z = -0.78 + t * 1.96
    const st = stationAt(POD, z)
    const p = surfaceAt(st, 0.9)
    // Fade the lip in and out so it does not end in a step at either extremity.
    const fade =
      Math.sin(Math.min(1, t / 0.1) * Math.PI * 0.5) *
      Math.sin(Math.min(1, (1 - t) / 0.16) * Math.PI * 0.5)
    const h = 0.01 + fade * 0.026
    ramp.push({ x: p.x, z, y0: p.y - 0.02, y1: p.y + h })
  }
  parts.push(bladeGeometry(ramp, 0.013))

  // SHOULDER CREASE. A real pod has a hard step along its widest line. A
  // superellipse is widest at y = (yTop + yBot)/2, so that line is exact; an 8 mm
  // ledge there splits the flank into two bands and puts a shadow between them.
  const crease: BladePathPoint[] = []
  for (let k = 0; k <= steps; k++) {
    const t = k / steps
    const z = -0.84 + t * 2.18
    const st = stationAt(POD, z)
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

// Sections run deep end -> mouth so the loft's normals point INWARD.
function buildInletThroat(
  sections: Station[],
  ring: number,
): THREE.BufferGeometry {
  const rings = sections.map((s) => bodySection(ring, s)).reverse()
  const g = loft(rings, { closed: true, caps: false })
  g.computeVertexNormals()
  return g
}

// SIDEPOD INLET — a real aperture, not a painted rectangle. Three things have to
// be true at once:
//  1. the sidepod must not be capped at the front (see `buildSidepod`);
//  2. there must be a chamfered LIP joining the skin to the mouth, or the open
//     ring shows daylight through the backfaces;
//  3. the throat must be deep AND close to a point, so the far end is black.
export function buildSidepodInlet(
  side: number,
  D: DetailSpec,
): THREE.BufferGeometry {
  // MUST match the sidepod's own ring count: the lip shares vertices with the
  // pod's now-uncapped front ring.
  const ring = D.ring
  const parts: THREE.BufferGeometry[] = []
  const skin: Station = { ...POD[0], x: side * POD[0].x }
  const mouth: Station = {
    z: -0.912,
    x: side * 0.574,
    hw: 0.104,
    yBot: 0.262,
    yTop: 0.392,
    nTop: 5.2,
    nBot: 4.6,
  }

  // Chamfered lip: mouth ring FIRST so the rows run +Z and the normals point out
  const lip = loft([bodySection(ring, mouth), bodySection(ring, skin)], {
    closed: true,
    caps: false,
  })
  lip.computeVertexNormals()
  parts.push(metricUV(lip, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1]))

  parts.push(
    buildInletThroat(
      [
        mouth,
        {
          z: -0.84,
          x: side * 0.566,
          hw: 0.088,
          yBot: 0.274,
          yTop: 0.38,
          nTop: 4.2,
          nBot: 3.8,
        },
        {
          z: -0.72,
          x: side * 0.552,
          hw: 0.074,
          yBot: 0.284,
          yTop: 0.366,
          nTop: 3.8,
          nBot: 3.4,
        },
        {
          z: -0.56,
          x: side * 0.516,
          hw: 0.044,
          yBot: 0.3,
          yTop: 0.344,
          nTop: 3.2,
          nBot: 3.0,
        },
        {
          z: -0.47,
          x: side * 0.5,
          hw: 0.005,
          yBot: 0.316,
          yTop: 0.328,
          nTop: 2.6,
          nBot: 2.6,
        },
      ],
      ring,
    ),
  )

  // UNDERBITE LIP. A horizontal shelf projecting ~120 mm forward of the mouth's
  // lower edge, with a small fence at each end.
  if (D.extras) {
    const shelf = new THREE.BoxGeometry(0.23, 0.014, 0.15)
    shelf.rotateX(-0.1)
    shelf.translate(side * 0.566, 0.246, -0.972)
    parts.push(matteUV(shelf))
    for (const e of [-1, 1]) {
      const fence = new THREE.BoxGeometry(0.011, 0.052, 0.128)
      fence.rotateY(e * side * 0.16)
      fence.translate(side * 0.566 + e * 0.112, 0.268, -0.966)
      parts.push(matteUV(fence))
    }
  }
  return mergeGeometries(parts)
}

export function buildAirboxInlet(D: DetailSpec): THREE.BufferGeometry {
  return buildInletThroat(
    [
      { z: -0.082, hw: 0.058, yBot: 0.828, yTop: 0.958, nTop: 2.4, nBot: 2.6 },
      { z: 0.04, hw: 0.048, yBot: 0.842, yTop: 0.944, nTop: 2.4, nBot: 2.6 },
      { z: 0.2, hw: 0.03, yBot: 0.868, yTop: 0.918, nTop: 2.2, nBot: 2.4 },
    ],
    Math.max(10, D.ring >> 1),
  )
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
