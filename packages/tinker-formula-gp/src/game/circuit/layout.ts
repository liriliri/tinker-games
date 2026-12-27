/** Authored circuit layout and the tangent-fillet solver for its corner polygon. */
import * as THREE from 'three'
import { clamp, lerp } from 'tinker-share/lib/math'
import type { LayoutVertex, FilletCorner, FilletResult } from './types'
export const UP = new THREE.Vector3(0, 1, 0)

/** Centreline-to-edge crown drop, in metres. */
const CROWN = 0.1

/**
 * Corners in travel order; the closing leg from last to first is the pit straight.
 * Units: `r` fillet radius (m), `y` elevation (m), `width` full racing width (m),
 * `bank` degrees positive into the corner; `sausage` marks exit kerbs.
 */
export const LAYOUT: LayoutVertex[] = [
  {
    name: 'Ascari',
    x: 1080,
    z: 24,
    y: 6,
    r: 72,
    width: 14.6,
    kerb: 'standard',
  },
  {
    name: 'Grand Courbe',
    x: 1296,
    z: 240,
    y: 17,
    r: 228,
    width: 15.2,
    bank: 2.4,
    kerb: 'apex',
    negative: true,
  },
  {
    name: 'Le Sommet',
    x: 1344,
    z: 516,
    y: 27,
    r: 108,
    width: 14.0,
    bank: 1.8,
    kerb: 'standard',
  },
  {
    name: 'Belvedere',
    x: 1176,
    z: 708,
    y: 29,
    r: 240,
    width: 15.2,
    bank: 2.2,
    kerb: 'apex',
  },
  {
    name: 'Epingle',
    x: 1224,
    z: 948,
    y: 26,
    r: 50,
    width: 12.6,
    kerb: 'standard',
    sausage: true,
  },
  {
    name: 'La Cuvette',
    x: 1020,
    z: 1032,
    y: 0,
    r: 360,
    width: 15.2,
    kerb: 'apex',
  },
  {
    name: 'Raidillon',
    x: 912,
    z: 1236,
    y: 22,
    r: 132,
    width: 13.6,
    bank: 3.0,
    kerb: 'standard',
  },
  {
    name: 'Le Toit',
    x: 996,
    z: 1452,
    y: 34,
    r: 130,
    width: 13.8,
    bank: 2.0,
    kerb: 'standard',
  },
  {
    name: 'Renault',
    x: 300,
    z: 1596,
    y: 27,
    r: 45,
    width: 12.4,
    kerb: 'standard',
    sausage: true,
  },
  {
    name: 'Bosquet',
    x: 120,
    z: 1300,
    y: 22,
    r: 144,
    width: 13.8,
    bank: 1.6,
    kerb: 'standard',
  },
  {
    name: 'Le Bol',
    x: -168,
    z: 1236,
    y: 15,
    r: 130,
    width: 14.4,
    bank: 5.0,
    kerb: 'standard',
  },
  {
    name: 'Farine',
    x: -120,
    z: 996,
    y: 11,
    r: 150,
    width: 14.6,
    bank: 1.6,
    kerb: 'apex',
  },
  {
    name: 'Chicane Nord',
    x: -330,
    z: 900,
    y: 13,
    r: 32,
    width: 12.4,
    kerb: 'standard',
  },
  {
    name: 'Chicane Sud',
    x: -300,
    z: 760,
    y: 14,
    r: 38,
    width: 12.6,
    kerb: 'standard',
    sausage: true,
  },
  {
    name: 'Les Combes',
    x: -480,
    z: 576,
    y: 18,
    r: 168,
    width: 14.4,
    bank: 1.8,
    kerb: 'standard',
  },
  {
    name: 'Blanchard',
    x: -396,
    z: 276,
    y: 15,
    r: 216,
    width: 15.0,
    bank: 1.4,
    kerb: 'apex',
    negative: true,
  },
  {
    name: 'La Source',
    x: -216,
    z: 60,
    y: 10,
    r: 92,
    width: 14.2,
    kerb: 'standard',
  },
  { name: 'Kink', x: 60, z: -34, y: 8, r: 620, width: 15.2, kerb: 'none' },
]

/** Layout corner the start line sits in front of, and its distance in metres. */
export const START_CORNER = 0
export const START_BEFORE = 700

export const TRACK_WIDTH = 15.2 // widest racing surface (= 2 * halfWidth)
export const SAMPLE_STEP = 2.0 // metres between stored samples
export const VERGE = 1.1 // paved shoulder outside halfWidth
export const KERB_TILE = 4.0 // metres per kerbStripe tile (worldSize)

/**
 * Racing-surface height relative to the centreline:
 * `-|lateral| / halfWidth * CROWN + banking * lateral * 0.5`.
 * `banking` is negative in a right-hand corner so the outside edge rises, and
 * road, kerbs and terrain all read the surface through this expression.
 */
export function crossSlope(
  halfWidth: number,
  banking: number,
  lateral: number,
): number {
  return -Math.abs(lateral / halfWidth) * CROWN + banking * lateral * 0.5
}

/**
 * Drop from the road edge across the paved shoulder; the road, kerb flange and
 * carved terrain share it, so the kerb cannot float above the asphalt.
 */
export function vergeDroop(halfWidth: number, lateralAbs: number): number {
  return (
    clamp(VERGE / 22, 0, 1) *
    0.85 *
    clamp((lateralAbs - halfWidth) / VERGE, 0, 1)
  )
}

/**
 * Round every vertex of a closed polygon with a tangent circular fillet;
 * `owner[i]` is the LAYOUT index of the arc that produced point i, or -1 on straights.
 */
export function filletPolygon(verts: readonly LayoutVertex[]): FilletResult {
  const n = verts.length

  const corners = verts.map((cur: LayoutVertex, i: number): FilletCorner => {
    const prev = verts[(i - 1 + n) % n]
    const next = verts[(i + 1) % n]
    const inDir = new THREE.Vector2(cur.x - prev.x, cur.z - prev.z)
    const outDir = new THREE.Vector2(next.x - cur.x, next.z - cur.z)
    const lenIn = inDir.length(),
      lenOut = outDir.length()
    inDir.divideScalar(lenIn)
    outDir.divideScalar(lenOut)

    const turn = Math.acos(
      clamp(inDir.x * outDir.x + inDir.y * outDir.y, -1, 1),
    )
    let radius = cur.r
    let tan = radius * Math.tan(turn / 2)
    const maxT = Math.min(lenIn, lenOut) * 0.46
    if (tan > maxT) {
      tan = maxT
      radius = tan / Math.tan(Math.max(turn, 1e-4) / 2)
    }

    const start = new THREE.Vector2(cur.x, cur.z).addScaledVector(inDir, -tan)
    const end = new THREE.Vector2(cur.x, cur.z).addScaledVector(outDir, tan)
    // Positive (x, z) cross product turns right, matching the sign of `curvature`.
    const sign = inDir.x * outDir.y - inDir.y * outDir.x >= 0 ? 1 : -1
    const perp = new THREE.Vector2(-inDir.y, inDir.x).multiplyScalar(sign)
    const centre = start.clone().addScaledVector(perp, radius)
    const a0 = Math.atan2(start.y - centre.y, start.x - centre.x)
    const a1 = Math.atan2(end.y - centre.y, end.x - centre.x)
    let sweep = a1 - a0
    while (sweep > Math.PI) sweep -= Math.PI * 2
    while (sweep < -Math.PI) sweep += Math.PI * 2
    return { cur, start, end, centre, radius, a0, sweep, turn, side: sign }
  })

  const pts: THREE.Vector2[] = [],
    owner: number[] = []
  for (let i = 0; i < n; i++) {
    const c = corners[i]
    const steps = Math.max(6, Math.ceil((Math.abs(c.sweep) * c.radius) / 4))
    for (let k = 0; k <= steps; k++) {
      const a = c.a0 + c.sweep * (k / steps)
      pts.push(
        new THREE.Vector2(
          c.centre.x + Math.cos(a) * c.radius,
          c.centre.y + Math.sin(a) * c.radius,
        ),
      )
      owner.push(i)
    }
    const nx = corners[(i + 1) % n]
    const segLen = c.end.distanceTo(nx.start)
    const straightSteps = Math.max(1, Math.ceil(segLen / 10))
    for (let k = 1; k < straightSteps; k++) {
      const t = k / straightSteps
      pts.push(
        new THREE.Vector2(
          lerp(c.end.x, nx.start.x, t),
          lerp(c.end.y, nx.start.y, t),
        ),
      )
      owner.push(-1)
    }
  }
  // Cumulative length: arcs are sampled denser than straights, so index is no distance proxy.
  const cum = new Float32Array(pts.length + 1)
  for (let i = 1; i <= pts.length; i++)
    cum[i] = cum[i - 1] + pts[i - 1].distanceTo(pts[i % pts.length])
  return { pts, owner, corners, cum, perimeter: cum[pts.length] }
}
