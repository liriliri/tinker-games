import { loft } from '../../../../../lib/models/geometry'
import { bodyU } from '../livery/constants'
import * as THREE from 'three'

export const smooth = (a: number, b: number, x: number): number =>
  THREE.MathUtils.smoothstep(x, a, b)

interface SectionOptions {
  hw: number
  yTop: number
  yBot: number
  nTop?: number
  nBot?: number
  waist?: number
  waistPow?: number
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
  return { px, py }
}

// Loft rings wind clockwise when viewed along the direction of travel through the rows.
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
  'crown',
  'crownPow',
] as const

// The shared loft helper winds both cap fans inward for these rings.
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

// Limit Hermite slopes at extrema to avoid overshoot at the narrow tail.
export function refineStations<T extends Station>(rows: T[]): T[] {
  const result: T[] = []
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i],
      b = rows[i + 1]
    result.push(a)
    const span = b.z - a.z
    for (let step = 1; step < 2; step++) {
      const t = step / 2
      const row = stationAt(rows, a.z + span * t)
      for (const key of ['hw', 'x', 'yTop', 'yBot', 'crown'] as const) {
        const start = a[key],
          end = b[key]
        if (start === undefined || end === undefined) continue
        const slope = (end - start) / span
        const tangent = (at: Station, other?: Station) => {
          if (other?.[key] === undefined) return slope
          const adjacent = (other[key]! - at[key]!) / (other.z - at.z)
          return adjacent * slope > 0
            ? (2 * adjacent * slope) / (adjacent + slope)
            : 0
        }
        row[key] =
          THREE.MathUtils.smoothstep(t, 0, 1) * (end - start) +
          start +
          span *
            t *
            (1 - t) *
            ((1 - t) * tangent(a, rows[i - 1]) - t * tangent(b, rows[i + 2]))
      }
      result.push(row as T)
    }
  }
  result.push(rows[rows.length - 1])
  return result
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

// The nose extends past u = 0. Clamp to keep the tail paint from wrapping onto it.
export function bodyUV(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = g.getAttribute('uv')
  const pos = g.getAttribute('position')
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

export const TOW_TILE = 0.115

// Match the texture repeats in createMaterials to keep a consistent weave scale.
export const WEAVE: Record<'carbon' | 'carbonMatte', [number, number]> = {
  carbon: [4 * TOW_TILE, 8 * TOW_TILE],
  carbonMatte: [3.4 * TOW_TILE, 3.4 * TOW_TILE],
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

interface AerofoilOptions {
  nose?: number
  te?: number
  teChamfer?: number
}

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
    let x = 0.5 * (1 - Math.cos((i / n) * Math.PI))
    if (te > 0 && i === n) x = 1 - teChamfer
    upper.push(new THREE.Vector2(x, yc(x) + yt(x) * 0.5))
    lower.push(new THREE.Vector2(x, yc(x) - yt(x) * 0.5))
  }
  if (te > 0) {
    const h = te * 0.5 * 0.42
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
      const uy = dz * sa + dy * ca
      const uz = dz * ca - dy * sa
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
  bevelSegments?: number
}

export function plateGeometry(
  outline: [number, number][],
  thickness: number,
  o: PlateOptions = {},
): THREE.BufferGeometry {
  const { curveSegments = 4, curl = null, bevel = 0.4, bevelSegments = 1 } = o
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
    bevelSegments,
    curveSegments,
  })
  g.translate(0, 0, -thickness / 2)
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
    const zc = cz + chord * 0.5 * -c + sweep
    const xc = thick * 0.5 * s * Math.pow(1 - c * c, 0.25) * 1.35
    pts.push({ z: zc, x: xc })
  }
  return pts
}
