import * as THREE from 'three'
import type { Environment } from '../environment'
import { ribbonGeometry } from '../geometry'
import { decimateSpan } from '../../layout'
import { accessRoadMaterial } from './exteriorRoad'

export interface RoadSegmentInput {
  rows: THREE.Vector3[][]
  halfWidth: number
  /** Index of the node/point along this segment where intersections occur. */
  name: string
}

interface GraphNode {
  id: number
  x: number
  y: number
  z: number
  arms: GraphArm[]
}

interface GraphArm {
  edge: GraphEdge
  atStart: boolean
  /** Outgoing unit direction from this node into the edge. */
  ux: number
  uz: number
  /** CCW polar angle in XZ plane viewed from +Y. */
  angle: number
  halfWidth: number
  /** Distance from node along (ux, uz) where the edge starts. */
  setback: number
  /** Exact left/right cut vertices shared with the junction polygon. */
  left: THREE.Vector3
  right: THREE.Vector3
}

interface GraphEdge {
  from: GraphNode
  to: GraphNode
  halfWidth: number
  /** Sampled centerline points from `from` to `to` (including endpoints). */
  points: THREE.Vector3[]
  trimStart: number
  trimEnd: number
  startArm?: GraphArm
  endArm?: GraphArm
}

interface Vec2 {
  x: number
  z: number
}

const FILLET_SEGMENTS = 4
const FILLET_PAD = 1.6
const SERVICE_OUTER = 7.9

/** Left-hand normal in XZ plane when viewed from +Y (CCW 90° from forward). */
function leftNormal(ux: number, uz: number): Vec2 {
  return { x: uz, z: -ux }
}

/** Intersect two 2D lines: p1 + t*d1 and p2 + s*d2. */
function intersectLines2D(
  p1: Vec2,
  d1: Vec2,
  p2: Vec2,
  d2: Vec2,
): Vec2 | undefined {
  const denom = d1.x * d2.z - d1.z * d2.x
  if (Math.abs(denom) < 0.08) return undefined
  const dx = p2.x - p1.x
  const dz = p2.z - p1.z
  const t = (dx * d2.z - dz * d2.x) / denom
  return { x: p1.x + d1.x * t, z: p1.z + d1.z * t }
}

function polylineLength(points: THREE.Vector3[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(
      points[i].x - points[i - 1].x,
      points[i].z - points[i - 1].z,
    )
  }
  return total
}

function samplePolylineAt(
  points: THREE.Vector3[],
  distance: number,
): { pos: THREE.Vector3; ux: number; uz: number } {
  let walked = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const seg = Math.hypot(b.x - a.x, b.z - a.z)
    if (seg < 1e-5) continue
    if (walked + seg >= distance || i === points.length - 1) {
      const t = Math.max(0, Math.min(1, (distance - walked) / seg))
      return {
        pos: new THREE.Vector3(
          a.x + (b.x - a.x) * t,
          a.y + (b.y - a.y) * t,
          a.z + (b.z - a.z) * t,
        ),
        ux: (b.x - a.x) / seg,
        uz: (b.z - a.z) / seg,
      }
    }
    walked += seg
  }
  const p = points[0]
  return { pos: p.clone(), ux: 1, uz: 0 }
}

function slicePolyline(
  points: THREE.Vector3[],
  fromDist: number,
  toDist: number,
): { pos: THREE.Vector3; ux: number; uz: number }[] {
  if (toDist <= fromDist + 0.05) return []
  const result: { pos: THREE.Vector3; ux: number; uz: number }[] = []
  result.push(samplePolylineAt(points, fromDist))
  let walked = 0
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]
    const b = points[i]
    walked += Math.hypot(b.x - a.x, b.z - a.z)
    if (walked <= fromDist + 0.25 || walked >= toDist - 0.25) continue
    const prev = points[i - 1]
    const next = points[i + 1]
    const dx = next.x - prev.x
    const dz = next.z - prev.z
    const len = Math.hypot(dx, dz) || 1
    result.push({ pos: b.clone(), ux: dx / len, uz: dz / len })
  }
  result.push(samplePolylineAt(points, toDist))
  return result
}

function pushVertex(
  positions: number[],
  uvs: number[],
  colours: number[],
  p: THREE.Vector3,
  shade: number,
): number {
  const idx = positions.length / 3
  positions.push(p.x, p.y, p.z)
  uvs.push(p.x / 4, p.z / 4)
  colours.push(shade, shade * 0.98, shade * 0.93)
  return idx
}

function clipEndpointToServiceRoad(
  env: Environment,
  tip: THREE.Vector3,
  prev: THREE.Vector3,
  halfWidth: number,
): [THREE.Vector3, THREE.Vector3, THREE.Vector3] | undefined {
  const c = env.circuit
  const near = c.nearest(tip)
  const side = Math.sign(near.lateral) || 1
  const smIdx = c.sampleIndex(near.s)
  const barrier = env._outerBarrierWidth(smIdx, side)
  const limit = barrier + SERVICE_OUTER
  if (Math.abs(near.lateral) >= limit + 12) return undefined

  const dx = tip.x - prev.x
  const dz = tip.z - prev.z
  const len = Math.hypot(dx, dz)
  if (len < 1e-4) return undefined
  const ux = dx / len
  const uz = dz / len
  const ln = leftNormal(ux, uz)

  const clipPoint = (latOffset: number) => {
    const px = tip.x + ln.x * latOffset
    const pz = tip.z + ln.z * latOffset
    const p = new THREE.Vector3(px, tip.y, pz)
    const pNear = c.nearest(p)
    const pSide = Math.sign(pNear.lateral) || 1
    const pIdx = c.sampleIndex(pNear.s)
    const pLimit = env._outerBarrierWidth(pIdx, pSide) + SERVICE_OUTER - 0.15
    const sm = c.samples[pIdx]
    const denom = (ux * sm.right.x + uz * sm.right.z) * pSide
    if (Math.abs(denom) > 0.15) {
      const step = (pLimit - Math.abs(pNear.lateral)) / denom
      if (Math.abs(step) < 16) {
        p.x += ux * step
        p.z += uz * step
      }
    }
    p.y = env.surfaceHeightAt(p.x, p.z, tip.y) - 0.005
    return p
  }

  return [clipPoint(halfWidth), clipPoint(0), clipPoint(-halfWidth)]
}

/**
 * Builds a single unified, non-overlapping mesh for an infield road network
 * using a planar Road Graph with rounded-corner (filleted) junction polygons.
 */
export function buildInfieldRoadGraphMesh(
  env: Environment,
  spineRows: THREE.Vector3[][],
  crossList: { index: number; rows: THREE.Vector3[][] }[],
  halfWidth = 3.2,
  brightness = 0.91,
): THREE.Mesh | undefined {
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  const makeNode = (p: THREE.Vector3): GraphNode => {
    const node: GraphNode = { id: nodes.length, x: p.x, y: p.y, z: p.z, arms: [] }
    nodes.push(node)
    return node
  }

  const spinePts = spineRows.map((r) => r[1].clone())
  if (spinePts.length < 2) return undefined

  // Split spine at every crossing index so each intersection is a true graph node.
  const sortedCrosses = [...crossList]
    .filter((c) => c.index > 0 && c.index < spinePts.length - 1)
    .sort((a, b) => a.index - b.index)

  const spineStart = makeNode(spinePts[0])
  let prevSpineNode = spineStart
  let prevIdx = 0
  const crossNodes = new Map<number, GraphNode>()

  for (const cross of sortedCrosses) {
    const node = makeNode(spinePts[cross.index])
    crossNodes.set(cross.index, node)
    const segPts = spinePts.slice(prevIdx, cross.index + 1)
    if (segPts.length >= 2) {
      edges.push({
        from: prevSpineNode,
        to: node,
        halfWidth,
        points: segPts,
        trimStart: 0,
        trimEnd: 0,
      })
    }
    prevSpineNode = node
    prevIdx = cross.index
  }
  const spineEnd = makeNode(spinePts[spinePts.length - 1])
  const lastSpinePts = spinePts.slice(prevIdx)
  if (lastSpinePts.length >= 2) {
    edges.push({
      from: prevSpineNode,
      to: spineEnd,
      halfWidth,
      points: lastSpinePts,
      trimStart: 0,
      trimEnd: 0,
    })
  }

  // Split each cross road at the junction node on the spine.
  for (const cross of sortedCrosses) {
    const jNode = crossNodes.get(cross.index)!
    const cPts = cross.rows.map((r) => r[1].clone())
    if (cPts.length < 3) continue
    let bestI = 0
    let bestD = Infinity
    for (let i = 0; i < cPts.length; i++) {
      const d = Math.hypot(cPts[i].x - jNode.x, cPts[i].z - jNode.z)
      if (d < bestD) {
        bestD = d
        bestI = i
      }
    }
    if (bestI >= 1) {
      const startNode = makeNode(cPts[0])
      const pts = cPts.slice(0, bestI + 1)
      pts[pts.length - 1] = new THREE.Vector3(jNode.x, jNode.y, jNode.z)
      edges.push({
        from: startNode,
        to: jNode,
        halfWidth,
        points: pts,
        trimStart: 0,
        trimEnd: 0,
      })
    }
    if (bestI < cPts.length - 1) {
      const endNode = makeNode(cPts[cPts.length - 1])
      const pts = cPts.slice(bestI)
      pts[0] = new THREE.Vector3(jNode.x, jNode.y, jNode.z)
      edges.push({
        from: jNode,
        to: endNode,
        halfWidth,
        points: pts,
        trimStart: 0,
        trimEnd: 0,
      })
    }
  }

  // Build arms on every node.
  for (const edge of edges) {
    const len = polylineLength(edge.points)
    if (len < 0.5) continue
    const sStart = samplePolylineAt(edge.points, Math.min(2, len * 0.25))
    const sEnd = samplePolylineAt(
      edge.points,
      Math.max(0, len - Math.min(2, len * 0.25)),
    )
    const startArm: GraphArm = {
      edge,
      atStart: true,
      ux: sStart.ux,
      uz: sStart.uz,
      angle: Math.atan2(-sStart.uz, sStart.ux),
      halfWidth: edge.halfWidth,
      setback: 0,
      left: new THREE.Vector3(),
      right: new THREE.Vector3(),
    }
    const endArm: GraphArm = {
      edge,
      atStart: false,
      ux: -sEnd.ux,
      uz: -sEnd.uz,
      angle: Math.atan2(sEnd.uz, -sEnd.ux),
      halfWidth: edge.halfWidth,
      setback: 0,
      left: new THREE.Vector3(),
      right: new THREE.Vector3(),
    }
    edge.startArm = startArm
    edge.endArm = endArm
    edge.from.arms.push(startArm)
    edge.to.arms.push(endArm)
  }

  // Compute exact setback distances and corner control points per junction node.
  const nodeCorners = new Map<number, (Vec2 | undefined)[]>()
  for (const node of nodes) {
    if (node.arms.length < 2) continue
    node.arms.sort((a, b) => a.angle - b.angle)
    const m = node.arms.length
    const corners: (Vec2 | undefined)[] = new Array(m)

    for (let k = 0; k < m; k++) {
      const a = node.arms[k]
      const b = node.arms[(k + 1) % m]
      const la = leftNormal(a.ux, a.uz)
      const lb = leftNormal(b.ux, b.uz)
      const pA = {
        x: node.x + la.x * a.halfWidth,
        z: node.z + la.z * a.halfWidth,
      }
      // Arm b's right edge is -leftNormal(b)
      const pB = {
        x: node.x - lb.x * b.halfWidth,
        z: node.z - lb.z * b.halfWidth,
      }
      const hit = intersectLines2D(
        pA,
        { x: a.ux, z: a.uz },
        pB,
        { x: b.ux, z: b.uz },
      )
      corners[k] = hit
      if (hit) {
        const projA = (hit.x - node.x) * a.ux + (hit.z - node.z) * a.uz
        const projB = (hit.x - node.x) * b.ux + (hit.z - node.z) * b.uz
        a.setback = Math.max(a.setback, projA + FILLET_PAD)
        b.setback = Math.max(b.setback, projB + FILLET_PAD)
      } else {
        const fallback = Math.max(a.halfWidth, b.halfWidth) * 1.1
        a.setback = Math.max(a.setback, fallback)
        b.setback = Math.max(b.setback, fallback)
      }
    }

    // Clamp setbacks so no edge shrinks past its midpoint.
    for (const arm of node.arms) {
      const maxTrim = polylineLength(arm.edge.points) * 0.42
      arm.setback = Math.max(0, Math.min(arm.setback, maxTrim))
      if (arm.atStart) arm.edge.trimStart = arm.setback
      else arm.edge.trimEnd = arm.setback
    }
    nodeCorners.set(node.id, corners)
  }

  const positions: number[] = []
  const uvs: number[] = []
  const colours: number[] = []
  const indices: number[] = []
  const shade = brightness

  // Emit all trimmed edges (guaranteed zero overlap with junctions).
  for (const edge of edges) {
    const total = polylineLength(edge.points)
    const samples = slicePolyline(edge.points, edge.trimStart, total - edge.trimEnd)
    if (samples.length < 2) continue

    const rows: { left: THREE.Vector3; right: THREE.Vector3 }[] = []

    const n = samples.length
    for (let i = 0; i < n; i++) {
      const { pos, ux, uz } = samples[i]
      const ln = leftNormal(ux, uz)
      let leftP: THREE.Vector3
      let centerP: THREE.Vector3
      let rightP: THREE.Vector3

      if (i === 0 && edge.from.arms.length === 1) {
        const clipped = clipEndpointToServiceRoad(
          env,
          pos,
          samples[1].pos,
          edge.halfWidth,
        )
        if (clipped) {
          ;[leftP, centerP, rightP] = clipped
        } else {
          leftP = new THREE.Vector3(
            pos.x + ln.x * edge.halfWidth,
            pos.y,
            pos.z + ln.z * edge.halfWidth,
          )
          centerP = pos.clone()
          rightP = new THREE.Vector3(
            pos.x - ln.x * edge.halfWidth,
            pos.y,
            pos.z - ln.z * edge.halfWidth,
          )
        }
      } else if (i === n - 1 && edge.to.arms.length === 1) {
        const clipped = clipEndpointToServiceRoad(
          env,
          pos,
          samples[n - 2].pos,
          edge.halfWidth,
        )
        if (clipped) {
          ;[leftP, centerP, rightP] = clipped
        } else {
          leftP = new THREE.Vector3(
            pos.x + ln.x * edge.halfWidth,
            pos.y,
            pos.z + ln.z * edge.halfWidth,
          )
          centerP = pos.clone()
          rightP = new THREE.Vector3(
            pos.x - ln.x * edge.halfWidth,
            pos.y,
            pos.z - ln.z * edge.halfWidth,
          )
        }
      } else {
        leftP = new THREE.Vector3(
          pos.x + ln.x * edge.halfWidth,
          pos.y,
          pos.z + ln.z * edge.halfWidth,
        )
        centerP = pos.clone()
        rightP = new THREE.Vector3(
          pos.x - ln.x * edge.halfWidth,
          pos.y,
          pos.z - ln.z * edge.halfWidth,
        )
      }

      // Clamp the full cross-section above the current (post-graded) terrain
      // so sloped ground or grading never swallows the road ribbon.
      const groundLift =
        Math.max(
          env.terrainHeightAt(leftP.x, leftP.z),
          env.terrainHeightAt(centerP.x, centerP.z),
          env.terrainHeightAt(rightP.x, rightP.z),
        ) + 0.12
      const safeY = Math.max(centerP.y, groundLift)
      leftP.y = safeY
      rightP.y = safeY

      // Record exact shared cut vertices for adjacent junction polygons.
      if (i === 0 && edge.startArm) {
        edge.startArm.left.copy(leftP)
        edge.startArm.right.copy(rightP)
      }
      if (i === n - 1 && edge.endArm) {
        // Flip left/right because endArm points BACK into the edge.
        edge.endArm.left.copy(rightP)
        edge.endArm.right.copy(leftP)
      }

      rows.push({ left: leftP, right: rightP })
    }

    // Decimate straight, flat spans after terrain clamping so the road stays
    // clear of the ground while dropping redundant intermediate rows.
    const kept = decimateSpan(rows.length - 1, 8, (start, k, end) => {
      const a = rows[start]
      const b = rows[end]
      const r = rows[k]
      const t = (k - start) / (end - start)
      const lx = r.left.x - (a.left.x + (b.left.x - a.left.x) * t)
      const lz = r.left.z - (a.left.z + (b.left.z - a.left.z) * t)
      const rx = r.right.x - (a.right.x + (b.right.x - a.right.x) * t)
      const rz = r.right.z - (a.right.z + (b.right.z - a.right.z) * t)
      const posErr = Math.max(Math.hypot(lx, lz), Math.hypot(rx, rz))
      const yErr = Math.abs(r.left.y - (a.left.y + (b.left.y - a.left.y) * t))
      return Math.max(posErr / 0.08, yErr / 0.03)
    })

    const leftIdx: number[] = []
    const rightIdx: number[] = []
    for (const k of kept) {
      leftIdx.push(pushVertex(positions, uvs, colours, rows[k].left, shade))
      rightIdx.push(pushVertex(positions, uvs, colours, rows[k].right, shade))
    }

    for (let i = 0; i < kept.length - 1; i++) {
      // CCW winding viewed from +Y (left-to-right along forward).
      indices.push(leftIdx[i], rightIdx[i], rightIdx[i + 1])
      indices.push(leftIdx[i], rightIdx[i + 1], leftIdx[i + 1])
    }

    // Track accessBounds along each edge for tree/building clearance.
    for (let i = 1; i < n; i++) {
      env.accessBounds.push(
        new THREE.Box3()
          .setFromPoints([samples[i - 1].pos, samples[i].pos])
          .expandByScalar(edge.halfWidth + 0.5),
      )
    }
  }

  // Emit closed, filleted junction polygons sharing exact cut vertices with edges.
  for (const node of nodes) {
    const m = node.arms.length
    if (m < 2) continue
    const corners = nodeCorners.get(node.id)!
    const ring: THREE.Vector3[] = []
    let sumY = 0
    for (let k = 0; k < m; k++) {
      const a = node.arms[k]
      const b = node.arms[(k + 1) % m]
      // Note: going CCW around node: right edge of arm k -> left edge of arm k
      ring.push(a.right, a.left)
      sumY += a.right.y + a.left.y

      const corner = corners[k]
      if (corner) {
        const y0 = a.left.y
        const y1 = b.right.y
        for (let s = 1; s < FILLET_SEGMENTS; s++) {
          const t = s / FILLET_SEGMENTS
          const inv = 1 - t
          const fx = inv * inv * a.left.x + 2 * inv * t * corner.x + t * t * b.right.x
          const fz = inv * inv * a.left.z + 2 * inv * t * corner.z + t * t * b.right.z
          const fy = Math.max(
            y0 + (y1 - y0) * t,
            env.terrainHeightAt(fx, fz) + 0.12,
          )
          ring.push(new THREE.Vector3(fx, fy, fz))
        }
      }
    }

    const centerY = Math.max(
      sumY / (m * 2),
      env.terrainHeightAt(node.x, node.z) + 0.12,
    )
    const centerV = new THREE.Vector3(node.x, centerY, node.z)
    const centerIdx = pushVertex(positions, uvs, colours, centerV, shade)
    const ringIdx = ring.map((p) =>
      pushVertex(positions, uvs, colours, p, shade),
    )
    for (let i = 0; i < ringIdx.length; i++) {
      // CCW around +Y: (center, next, cur) or (center, cur, next)?
      // ring goes CCW (arm k right -> left -> arm k+1 right), so (center, cur, next) faces +Y.
      indices.push(centerIdx, ringIdx[i], ringIdx[(i + 1) % ringIdx.length])
    }
  }

  if (!indices.length) return undefined
  const geometry = ribbonGeometry(positions, uvs, colours, indices)
  const mesh = new THREE.Mesh(geometry, accessRoadMaterial(env.detail === 'low'))
  mesh.name = 'InfieldRoadNetwork'
  mesh.receiveShadow = true
  return mesh
}
