import * as THREE from 'three'
import { mergeGeometries } from '../../../../../lib/models/geometry'
import { plateGeometry } from './geometry'
import { BODY_V, bodyU } from '../livery/constants'
import type { DetailSpec } from './spec'

function haloShell(D: DetailSpec) {
  const n = D.low ? 8 : D.extras ? 24 : 16
  const points: THREE.Vector3[] = []
  const indices: number[] = []
  const add = (p: THREE.Vector3) => points.push(p) - 1
  function strip(a: number[], b: number[], length = a.length) {
    for (let i = 0; i < length; i++) {
      const j = (i + 1) % a.length
      indices.push(a[i], a[j], b[i], a[j], b[j], b[i])
    }
  }
  // Centreline from the brow to the right-hand rear mount.
  const half = [
    new THREE.Vector3(0, 0.864, -0.603),
    new THREE.Vector3(0.115, 0.862, -0.564),
    new THREE.Vector3(0.218, 0.853, -0.493),
    new THREE.Vector3(0.294, 0.819, -0.37),
    new THREE.Vector3(0.332, 0.716, -0.145),
    new THREE.Vector3(0.346, 0.574, 0.101),
    new THREE.Vector3(0.348, 0.505, 0.216),
  ]
  const left = half
    .slice(1)
    .reverse()
    .map(({ x, y, z }) => new THREE.Vector3(-x, y, z))
  const curve = new THREE.CatmullRomCurve3([...left, ...half])
  const up = new THREE.Vector3(0, 1, 0)
  // Leave an opening under the brow. Its four edges form the last
  // ring of the pillar, so both surfaces share vertices and normals.
  const start = D.arc / 2
  const end = start + n / 2
  const span = 0.072 / curve.getLength()
  const rows = Array.from({ length: end + start + 1 }, (_, i) => {
    const t =
      i < start
        ? (i / start) * (0.5 - span)
        : i > end
          ? 0.5 + span + ((i - end) / start) * (0.5 - span)
          : 0.5 + span * ((2 * (i - start)) / (end - start) - 1)
    const p = curve.getPointAt(t)
    const tangent = curve.getTangentAt(t)
    const outward = new THREE.Vector3().crossVectors(up, tangent).normalize()
    const vertical = new THREE.Vector3().crossVectors(tangent, outward)
    const brow = 1 - THREE.MathUtils.smoothstep(Math.abs(p.x), 0, 0.14)
    return Array.from({ length: n }, (_, j) => {
      if (i > start && i < end && j > n / 2) return -1
      const a = (j * 2 * Math.PI) / n
      return add(
        p
          .clone()
          .addScaledVector(outward, Math.cos(a) * (0.044 + 0.022 * brow))
          .addScaledVector(vertical, Math.sin(a) * (0.037 + 0.004 * brow)),
      )
    })
  })
  for (let i = 0; i < rows.length - 1; i++)
    strip(rows[i], rows[i + 1], i >= start && i < end ? n / 2 : n)

  // Walk clockwise from the right-hand edge towards the nose.
  const rim: number[] = []
  for (let j = (3 * n) / 4; j < n; j++) rim.push(rows[end][j])
  for (let i = end; i > start; i--) rim.push(rows[i][0])
  for (let j = n; j > n / 2; j--) rim.push(rows[start][j % n])
  for (let i = start; i < end; i++) rim.push(rows[i][n / 2])
  for (let j = n / 2; j < (3 * n) / 4; j++) rim.push(rows[end][j])

  // Height, leading edge, trailing edge and half-width. The blade flares
  // into the nose and sweeps back under the brow.
  const stations = [
    [0.557, -0.99, -0.705, 0.034],
    [0.594, -0.967, -0.717, 0.025],
    [0.637, -0.925, -0.767, 0.016],
    [0.692, -0.873, -0.77, 0.012],
    [0.724, -0.843, -0.735, 0.016],
    [0.767, -0.8, -0.664, 0.027],
    [0.798, -0.77, -0.611, 0.044],
  ]
  const rings = stations.map(([y, front, back, width]) =>
    rim.map((_, i) => {
      const a = (i * 2 * Math.PI) / rim.length
      return add(
        new THREE.Vector3(
          width * Math.cos(a),
          y,
          (front + back) / 2 - ((back - front) / 2) * Math.sin(a),
        ),
      )
    }),
  )
  const neck = rings[rings.length - 1]
  const blendStart = points.length
  for (const t of [0.25, 0.5, 0.75]) {
    rings.push(
      rim.map((id, i) => {
        const p = points[neck[i]].clone().lerp(points[id], t)
        // Continue the blade's leading edge before rolling onto the hoop.
        p.z -=
          0.022 *
          Math.sin(Math.PI * t) *
          Math.max(0, Math.sin((i * 2 * Math.PI) / rim.length))
        return add(p)
      }),
    )
  }
  rings.push(rim)
  for (let i = 1; i < rings.length; i++) strip(rings[i - 1], rings[i])

  // Relax only the junction, holding the blade and upper hoop fixed.
  // Use edge neighbours only, avoiding bias from triangle diagonals.
  const adjacent = new Map<number, Set<number>>()
  for (const id of [...rim, ...neck]) adjacent.set(id, new Set())
  for (let i = blendStart; i < points.length; i++) adjacent.set(i, new Set())
  for (let i = 0; i < indices.length; i += 6) {
    const [a, b, c, , , d] = indices.slice(i, i + 6)
    adjacent.get(a)?.add(b).add(c)
    adjacent.get(b)?.add(a).add(d)
    adjacent.get(c)?.add(a).add(d)
    adjacent.get(d)?.add(b).add(c)
  }
  for (let pass = 0; pass < 6; pass++) {
    const next: THREE.Vector3[] = []
    for (const [id, neighbors] of adjacent) {
      const mean = new THREE.Vector3()
      for (const j of neighbors) mean.add(points[j])
      next.push(points[id].clone().lerp(mean.divideScalar(neighbors.size), 0.5))
    }
    let i = 0
    for (const id of adjacent.keys()) points[id] = next[i++]
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(points)
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export function buildHalo(D: DetailSpec) {
  const parts = [haloShell(D)]

  if (!D.low)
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
      parts.push(m)
      const boss = new THREE.CylinderGeometry(
        0.026,
        0.03,
        0.052,
        D.extras ? 12 : 6,
      )
      boss.rotateZ(Math.PI / 2)
      boss.translate(side * 0.348, 0.512, 0.216)
      parts.push(boss)
    }
  const geometry = mergeGeometries(parts)
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  // Project onto the upper-body livery so paint bands follow the tub.
  for (let i = 0; i < position.count; i++) {
    const x = THREE.MathUtils.clamp(position.getX(i) / 0.4, -1, 1)
    uv.setXY(
      i,
      bodyU(position.getZ(i)),
      BODY_V.top - Math.asin(x) / (2 * Math.PI),
    )
  }
  return geometry
}
