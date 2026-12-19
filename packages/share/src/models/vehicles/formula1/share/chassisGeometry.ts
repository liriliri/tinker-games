/**
 * Shared lofting, section and UV helpers for the bodywork.
 *
 * loft() needs (ring tangent) x (row direction) to point OUT of the surface, so every ring must read CLOCKWISE looking along the row direction.
 */

import { loft } from '../../../../lib/three/geometry'
import { bodyU } from './liveryConstants'
import * as THREE from 'three'

export const smooth = (a: number, b: number, x: number): number =>
  THREE.MathUtils.smoothstep(x, a, b)

// Cross-section helpers

interface SectionOptions {
  hw: number
  yTop: number
  yBot: number
  nTop?: number
  nBot?: number
  waist?: number
  waistPow?: number
  openHW?: number
  openDepth?: number
  crown?: number
  crownPow?: number
}

export interface Station extends SectionOptions {
  z: number
  x?: number
}

export interface PodStation extends Station {
  x: number
}

// A closed body cross-section in the XY plane at a given z.
//
// Angular convention matches BODY-UV: a = 0 is +X (the section's right) and the
// angle increases upward, so the loft's ring parameter lands on
// v = 0 right, 0.25 top, 0.50 left, 0.75 floor — exactly what livery.ts paints.
//
// `crown`/`crownPow` — THE SHOULDER ROLL-OVER: the deck drops by
// `crown * (|px|/hw)^crownPow` m, nothing on the centreline and the full amount
// at the widest line, so the top surface becomes a DOWNWASH RAMP into the flank.
export function sectionOffset(
  o: SectionOptions,
  a: number,
): { px: number; py: number } {
  const {
    hw,
    yTop,
    yBot,
    nTop = 3.4,
    nBot = 3.0,
    waist = 1,
    waistPow = 1.8,
    openHW = 0,
    openDepth = 0,
    crown = 0,
    crownPow = 1.8,
  } = o
  const hh = (yTop - yBot) * 0.5
  const ca = Math.cos(a),
    sa = Math.sin(a)
  const n = sa >= 0 ? nTop : nBot
  let px = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n) * hw
  let py = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n) * hh
  if (sa < 0 && waist < 1) px *= 1 - (1 - waist) * Math.pow(-sa, waistPow)
  if (sa > 0 && crown > 0)
    py -= crown * Math.pow(Math.min(1, Math.abs(px) / hw), crownPow)
  if (sa > 0 && openHW > 0) {
    const t = Math.abs(px) / openHW
    if (t < 1) py -= openDepth * Math.pow(1 - t * t, 0.55)
  }
  return { px, py }
}

export function bodySection(count: number, o: Station): THREE.Vector3[] {
  const { z, x = 0, yTop, yBot } = o
  const cy = (yTop + yBot) * 0.5
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < count; i++) {
    const { px, py } = sectionOffset(o, (i / count) * Math.PI * 2)
    pts.push(new THREE.Vector3(x + px, cy + py, z))
  }
  return pts
}

const STATION_KEYS = [
  'z',
  'x',
  'hw',
  'yTop',
  'yBot',
  'nTop',
  'nBot',
  'waist',
  'waistPow',
  'openHW',
  'openDepth',
  'crown',
  'crownPow',
] as const

// SEAL A LOFT'S END CAPS — `./assets.ts#loft({caps:true})` fan-caps the first
// and last rings, but both fans are wound the wrong way round: the cap triangle
// `(centre, p_c, p_c+1)` has normal `(p_c - centre) x (p_c+1 - p_c)`, which at
// the top of a counter-clockwise (x, y) ring is **+Z** — the front cap faces
// BACKWARDS, into the body. Both are back-face culled from outside, so every
// `caps: true` part on the car is a tube open at both ends.
//
// MEASURED (`tools/_chray.mjs --shot front --px 799,515`): a nose-centreline ray
// terminated on the top surface of the floor at car-local (0.005, 0.051, +0.010)
// with normal (0, 1, 0) — seen from a head-on camera through the front of the car.
//
// Only the last `2 * cols` triangles are caps; the side-wall winding is left
// alone. Call BEFORE `computeVertexNormals`.
function sealCaps(g: THREE.BufferGeometry, cols: number): THREE.BufferGeometry {
  const idx = g.getIndex()
  if (!idx) return g
  const a = idx.array as Uint16Array | Uint32Array
  for (let i = a.length - cols * 6; i < a.length; i += 3) {
    const t = a[i + 1]
    a[i + 1] = a[i + 2]
    a[i + 2] = t
  }
  idx.needsUpdate = true
  return g
}

export function loftSolid(
  sections: THREE.Vector3[][],
  o = {},
): THREE.BufferGeometry {
  return sealCaps(loft(sections, { ...o, caps: true }), sections[0].length)
}

export function stationAt(list: Station[], z: number): Station {
  let i = 0
  while (i < list.length - 2 && list[i + 1].z < z) i++
  const a = list[i],
    b = list[i + 1]
  const t = THREE.MathUtils.clamp((z - a.z) / (b.z - a.z || 1), 0, 1)
  const out: Partial<Station> = {}
  for (const k of STATION_KEYS) {
    const av = a[k]
    const bv = b[k]
    if (av === undefined && bv === undefined) continue
    out[k] = THREE.MathUtils.lerp(av ?? bv!, bv ?? av!, t)
  }
  return out as Station
}

function expandRing(pts: THREE.Vector3[], d: number): THREE.Vector3[] {
  const c = new THREE.Vector3()
  for (const p of pts) c.add(p)
  c.divideScalar(pts.length)
  return pts.map((p) => {
    const dx = p.x - c.x,
      dy = p.y - c.y
    const l = Math.hypot(dx, dy) || 1
    return new THREE.Vector3(p.x + (dx / l) * d, p.y + (dy / l) * d, p.z)
  })
}

export function shutline(
  stations: Station[],
  z: number,
  ring: number,
  { halfLen = 0.008, grow = 0.004 } = {},
): THREE.BufferGeometry {
  const a = bodySection(ring, {
    ...stationAt(stations, z - halfLen),
    z: z - halfLen,
  })
  const b = bodySection(ring, {
    ...stationAt(stations, z + halfLen),
    z: z + halfLen,
  })
  return loft([expandRing(a, grow), expandRing(b, grow)], {
    closed: true,
    caps: false,
  })
}

export function bodyUV(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = g.getAttribute('uv')
  const pos = g.getAttribute('position')
  // CLAMPED. The nose tip is at z = -3.180 but `livery.BODY_Z0` is -3.00, so
  // `bodyU` goes NEGATIVE over the front 180 mm and the wrapping livery samples
  // u ~0.97 there — the tail of the car — on the blunt tip face.
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      THREE.MathUtils.clamp(bodyU(pos.getZ(i)), 0.0004, 0.9996),
      uv.getX(i),
    )
  }
  uv.needsUpdate = true
  return g
}

interface BodyLoftOptions {
  caps?: boolean
  reverse?: boolean

  tile?: [number, number] | null
}

export function bodyLoft(
  stations: Station[],
  ring: number,
  { caps = true, reverse = false, tile = null }: BodyLoftOptions = {},
): THREE.BufferGeometry {
  const sections = stations.map((s) => bodySection(ring, s))
  if (reverse) sections.reverse()
  const g = caps
    ? loftSolid(sections, { closed: true })
    : loft(sections, { closed: true, caps: false })
  g.computeVertexNormals()
  if (tile) loftUV(g, sections, tile[0], tile[1])
  return g
}

// Carbon-weave UV scaling
// `materials.ts` tiles the shared 0.25 m weave tile by (4, 8) for `carbon` and
// (3.4, 3.4) for `carbonMatte`, so ONE UV UNIT must span repeat * 0.25 metres
// of real surface for the tows to land at 5 mm. Raw loft/extrude UVs smear those
// 5 mm tows into 100:1 stripes.
//
// The tile is 50 tow crossings across `TOW_TILE` metres, and a 2/2 twill's
// diagonal rib repeats every FOUR crossings, so the visible pitch is
// 4 * TOW_TILE / 50: at 0.25 m that rib is 20 mm against a real 7-9 mm.
const TOW_TILE = 0.115

export const WEAVE: Record<'carbon' | 'carbonMatte', [number, number]> = {
  carbon: [4 * TOW_TILE, 8 * TOW_TILE], // matches repeat (4, 8)
  carbonMatte: [3.4 * TOW_TILE, 3.4 * TOW_TILE], // matches repeat (3.4, 3.4)
}

export function loftUV(
  g: THREE.BufferGeometry,
  sections: THREE.Vector3[][],
  tileU: number,
  tileV: number,
  closed = true,
): THREE.BufferGeometry {
  const rows = sections.length,
    cols = sections[0].length
  const colCount = closed ? cols + 1 : cols
  const uv = g.getAttribute('uv')
  const perim = new Float32Array(colCount)
  for (let c = 1; c < colCount; c++) {
    let d = 0
    for (let r = 0; r < rows; r++)
      d += sections[r][(c - 1) % cols].distanceTo(sections[r][c % cols])
    perim[c] = perim[c - 1] + d / rows
  }
  const along = new Float32Array(rows)
  for (let r = 1; r < rows; r++) {
    let d = 0
    for (let c = 0; c < cols; c++)
      d += sections[r][c].distanceTo(sections[r - 1][c])
    along[r] = along[r - 1] + d / cols
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < colCount; c++) {
      const i = r * colCount + c
      if (i < uv.count) uv.setXY(i, perim[c] / tileU, along[r] / tileV)
    }
  }
  uv.needsUpdate = true
  return g
}

// Triplanar UVs in metres: each vertex projects along the dominant axis of its
// own normal.
export function metricUV(
  g: THREE.BufferGeometry,
  tileU: number,
  tileV: number,
): THREE.BufferGeometry {
  const pos = g.getAttribute('position')
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  const nrm = g.getAttribute('normal')
  let uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2)
    g.setAttribute('uv', uv)
  }
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i)),
      ny = Math.abs(nrm.getY(i)),
      nz = Math.abs(nrm.getZ(i))
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    if (nx >= ny && nx >= nz) uv.setXY(i, z / tileU, y / tileV)
    else if (ny >= nz) uv.setXY(i, x / tileU, z / tileV)
    else uv.setXY(i, x / tileU, y / tileV)
  }
  uv.needsUpdate = true
  return g
}

export const matteUV = (g: THREE.BufferGeometry): THREE.BufferGeometry =>
  metricUV(g, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1])

export const glossUV = (g: THREE.BufferGeometry): THREE.BufferGeometry =>
  metricUV(g, WEAVE.carbon[0], WEAVE.carbon[1])

// Aerofoil helpers

interface AerofoilOptions {
  nose?: number
  te?: number
  teChamfer?: number
}

// The ring is counter-clockwise in (chord, thickness), so a wing lofted from
// left (-x) to right (+x) faces outward.
//
// `nose` scales the sqrt term by `1 + (nose-1)(1-x)` — the bulge dies at the
// trailing edge and the section still CLOSES (scaling it flat leaves
// `yt(1) = 5t(0.2969(nose-1))`, a 91 mm-thick trailing edge at nose 2.05, a
// wedge rather than a wing). What it changes is the LEADING-EDGE RADIUS: NACA's
// radius is 1.1019 t^2 c, so on a 300 mm mainplane at t/c 0.058 that is
// **1.1 mm** — sub-pixel — and the elements silhouette as one corrugated slab.
// A real front-wing flap LE is 4-6 mm.
//
// `te` opens the trailing edge to a finite thickness, and `teChamfer` splits that
// blunt end into two facets: the upper facet turns to the sky, the blunt end
// stays in shade.
function aerofoilProfile(
  n = 9,
  thickness = 0.09,
  camber = 0.085,
  o: AerofoilOptions = {},
): THREE.Vector2[] {
  const { nose = 1, te = 0, teChamfer = 0.05 } = o
  const yt = (x: number): number =>
    5 *
      thickness *
      (0.2969 * Math.sqrt(x) * (1 + (nose - 1) * (1 - x)) -
        0.126 * x -
        0.3516 * x * x +
        0.2843 * x ** 3 -
        0.1036 * x ** 4) +
    te * x
  const yc = (x: number): number => -camber * 4 * x * (1 - x) // negative camber = downforce
  const upper: THREE.Vector2[] = [],
    lower: THREE.Vector2[] = []
  for (let i = 0; i <= n; i++) {
    // Cosine spacing packs points at the leading edge where curvature is high.
    let x = 0.5 * (1 - Math.cos((i / n) * Math.PI))
    // Pull the last station forward of the TE so the closing segment is the chamfer.
    if (te > 0 && i === n) x = 1 - teChamfer
    upper.push(new THREE.Vector2(x, yc(x) + yt(x) * 0.5))
    lower.push(new THREE.Vector2(x, yc(x) - yt(x) * 0.5))
  }
  if (te > 0) {
    const h = te * 0.5 * 0.42 // the blunt end, 42% of full TE
    upper.push(new THREE.Vector2(1, yc(1) + h))
    lower.push(new THREE.Vector2(1, yc(1) - h))
  }

  return [...upper, ...lower.slice(1, -1).reverse()]
}

export interface WingStation {
  x: number
  zLE: number
  y: number
  chord: number
  aoa: number
  roll?: number
}

interface WingOptions {
  profileN?: number
  thickness?: number
  camber?: number
  tile?: [number, number]
  nose?: number
  te?: number
  teChamfer?: number
}

// `aoa` positive raises the trailing edge; `roll` rotates the section about +Z.
export function buildWingGeometry(
  stations: WingStation[],
  o: WingOptions = {},
): THREE.BufferGeometry {
  const {
    profileN = 9,
    thickness = 0.085,
    camber = 0.09,
    tile = WEAVE.carbon,
    nose = 1,
    te = 0,
    teChamfer = 0.05,
  } = o
  const profile = aerofoilProfile(profileN, thickness, camber, {
    nose,
    te,
    teChamfer,
  })
  const sections = stations.map((st) => {
    const c = st.chord
    const ca = Math.cos(st.aoa),
      sa = Math.sin(st.aoa)
    const roll = st.roll ?? 0
    const cr = Math.cos(roll),
      sr = Math.sin(roll)
    return profile.map((p) => {
      const dz = p.x * c,
        dy = p.y * c
      const uy = dz * sa + dy * ca // vertical offset after angle of attack
      const uz = dz * ca - dy * sa // chordwise offset
      return new THREE.Vector3(st.x - uy * sr, st.y + uy * cr, st.zLE + uz)
    })
  })
  const g = loftSolid(sections, { closed: true })
  g.computeVertexNormals()
  loftUV(g, sections, tile[0], tile[1])
  return g
}

interface PlateOptions {
  curveSegments?: number
  curl?: ((y: number, z: number) => number) | null
  bevel?: number
}

// An upright plate drawn in the (carZ, carY) plane and extruded across X;
export function plateGeometry(
  outline: [number, number][],
  thickness: number,
  o: PlateOptions = {},
): THREE.BufferGeometry {
  // `bevel` is the chamfer as a FRACTION OF THE PLATE THICKNESS. `carbonMatte` is
  // a light satin with a clearcoat lobe, so a large chamfer draws a chrome pinstripe.
  const { curveSegments = 4, curl = null, bevel = 0.4 } = o
  const shape = new THREE.Shape()
  outline.forEach((p, i) =>
    i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1]),
  )
  shape.closePath()
  const b = thickness * bevel
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: b > 1e-4,
    bevelSize: b,
    bevelThickness: b,
    bevelSegments: 1,
    curveSegments,
  })
  g.translate(0, 0, -thickness / 2)
  // Shape-x -> +Z, extrusion depth -> X: the plate ends up upright and facing
  g.rotateY(-Math.PI / 2)
  if (curl) {
    const pos = g.getAttribute('position')
    for (let i = 0; i < pos.count; i++)
      pos.setX(i, pos.getX(i) + curl(pos.getY(i), pos.getZ(i)))
    pos.needsUpdate = true
    g.computeVertexNormals()
  }
  return g
}

export interface BladePathPoint {
  x: number
  z: number
  y0: number
  y1: number
}

export function bladeGeometry(
  path: BladePathPoint[],
  thickness: number,
  tile: [number, number] = WEAVE.carbonMatte,
): THREE.BufferGeometry {
  const half = thickness * 0.5
  const sections = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)],
      b = path[Math.min(path.length - 1, i + 1)]
    const tx = b.x - a.x,
      tz = b.z - a.z
    const l = Math.hypot(tx, tz) || 1
    // N = up x tangent, so the ring below reads clockwise along the path.
    const nx = tz / l,
      nz = -tx / l
    return [
      new THREE.Vector3(p.x + nx * half, p.y1, p.z + nz * half),
      new THREE.Vector3(p.x - nx * half, p.y1, p.z - nz * half),
      new THREE.Vector3(p.x - nx * half, p.y0, p.z - nz * half),
      new THREE.Vector3(p.x + nx * half, p.y0, p.z + nz * half),
    ]
  })
  const g = loftSolid(sections, { closed: true })
  g.computeVertexNormals()
  loftUV(g, sections, tile[0], tile[1])
  return g
}

export interface VerticalRow {
  y: number
  ring: { z: number; x: number }[]
}

// Rings are supplied as [{z, x}] and reordered to (cos a, -sin a) winding.
export function verticalLoft(
  rows: VerticalRow[],
  tile: [number, number] = WEAVE.carbonMatte,
): THREE.BufferGeometry {
  const sections = rows.map((row) =>
    row.ring.map((p) => new THREE.Vector3(p.x, row.y, p.z)),
  )
  const g = loftSolid(sections, { closed: true })
  g.computeVertexNormals()
  loftUV(g, sections, tile[0], tile[1])
  return g
}

export function strutRing(
  n: number,
  cz: number,
  chord: number,
  thick: number,
  sweep = 0,
): { z: number; x: number }[] {
  const pts: { z: number; x: number }[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const c = Math.cos(a),
      s = -Math.sin(a)
    // (c) walks the chord, (s) the thickness; |c|^0.7 fattens the nose.
    const zc = cz + chord * 0.5 * -c + sweep
    const xc = thick * 0.5 * s * Math.pow(1 - c * c, 0.25) * 1.35
    pts.push({ z: zc, x: xc })
  }
  return pts
}

// Body station tables
