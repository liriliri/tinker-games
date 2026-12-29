import * as THREE from 'three'
import { clamp, lerp } from '../../lib/math'
import type { LayoutVertex, FilletCorner, FilletResult } from './types'
/**
 * Round every vertex of a closed polygon with a tangent circular fillet;
 * `owner[i]` is the input vertex index of the arc that produced point i, or -1 on straights.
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

/** Subdivide `[0, lastIndex]` recursively, keeping endpoints and any index where `errorAt` exceeds 1. */
export function decimateSpan(
  lastIndex: number,
  maxSpan: number,
  errorAt: (start: number, index: number, end: number) => number,
): number[] {
  if (lastIndex <= 1) return lastIndex === 1 ? [0, 1] : [0]
  const kept = [0]
  const appendSpan = (start: number, end: number): void => {
    let split = -1
    let worstError = 1
    for (let i = start + 1; i < end; i++) {
      const error = errorAt(start, i, end)
      if (error > worstError) {
        worstError = error
        split = i
      }
    }
    if (split < 0) {
      kept.push(end)
      return
    }
    appendSpan(start, split)
    appendSpan(split, end)
  }
  for (let start = 0; start < lastIndex; start += maxSpan) {
    appendSpan(start, Math.min(start + maxSpan, lastIndex))
  }
  return kept
}
