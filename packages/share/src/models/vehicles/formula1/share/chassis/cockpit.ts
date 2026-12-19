import * as THREE from 'three'
import { loft, mergeGeometries } from '../../../../../lib/three/geometry'
import type { BodySpec } from './body'
import { bodySection, bodyUV, loftSolid, matteUV, stationAt } from './geometry'

// The painted shell, carbon lip and liner all use the same cut edge.
export function buildCockpit(D: BodySpec) {
  const opening = [
    [-0.726, 0.109],
    [-0.702, 0.165],
    [-0.64, 0.207],
    [-0.53, 0.239],
    [-0.35, 0.254],
    [-0.18, 0.256],
    [-0.055, 0.239],
    [0.032, 0.215],
    [0.085, 0.163],
  ]
  const front = D.tub.filter((st) => st.z < opening[0][0])
  const back = D.tub.filter((st) => st.z > opening[opening.length - 1][0])
  const count = D.extras ? 48 : 16
  const right = count / 8,
    left = 3 * right
  const rows = opening.map(([z, width]) => {
    const st = stationAt(D.tub, z)
    const ring = bodySection(count, st)
    const n = st.nTop!
    const angle = Math.acos((width / st.hw) ** (n / 2))
    const mid = (st.yTop + st.yBot) / 2
    for (let i = 0; i <= count / 2; i++) {
      const k = Math.min(i, count / 2 - i)
      const x =
        k <= right
          ? st.hw * Math.cos((angle * k) / right) ** (2 / n)
          : width * (2 - k / right)
      const y = mid + (st.yTop - mid) * (1 - (x / st.hw) ** n) ** (1 / n)
      ring[i].set(i <= count / 4 ? x : -x, y, z)
    }
    return ring
  })
  const shell = loftSolid(
    [
      ...front.map((st) => bodySection(count, st)),
      ...rows,
      ...back.map((st) => bodySection(count, st)),
    ],
    { closed: true },
  )
  const idx = shell.getIndex()!
  const faces: number[] = []
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i)
    const row = Math.floor(a / (count + 1)) - front.length
    const column = a % (count + 1)
    if (row >= 0 && row < rows.length - 1 && column >= right && column < left)
      continue
    faces.push(a, idx.getX(i + 1), idx.getX(i + 2))
  }
  shell.setIndex(faces)
  shell.computeVertexNormals()

  const edge = [
    ...rows.map((r) => r[right]).reverse(),
    ...rows[0].slice(right + 1, left),
    ...rows.map((r) => r[left]),
    ...rows[rows.length - 1].slice(right + 1, left).reverse(),
  ]
  const inset = (scale: number, y: number) =>
    edge.map(
      (p) => new THREE.Vector3(p.x * scale, y, (p.z + 0.32) * scale - 0.32),
    )
  const liner = loft(
    [edge, inset(0.985, 0.535), inset(0.88, 0.35), inset(0.69, 0.235)],
    { closed: true },
  )
  liner.computeVertexNormals()
  const rim = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(edge, true),
    D.extras ? 96 : 44,
    0.015,
    D.extras ? 8 : 5,
    true,
  )
  const base = new THREE.BoxGeometry(0.38, 0.036, 0.64).translate(
    0,
    0.22,
    -0.32,
  )
  const headrest = new THREE.CapsuleGeometry(0.084, 0.28, 3, 12)
  headrest
    .rotateZ(Math.PI / 2)
    .scale(1, 1.3, 0.88)
    .translate(0, 0.565, 0.022)
  const pads = [-1, 1].map((side) =>
    new THREE.CapsuleGeometry(0.043, 0.172, 3, 10)
      .rotateX(Math.PI / 2)
      .scale(1, 1.5, 1)
      .translate(side * 0.214, 0.583, -0.088),
  )
  const dash = new THREE.BoxGeometry(0.32, 0.133, 0.058).translate(
    0,
    0.514,
    -0.69,
  )
  const column = new THREE.CylinderGeometry(0.026, 0.035, 0.15, 12)
    .rotateX(1.24)
    .translate(0, 0.558, -0.63)
  return {
    shell: bodyUV(shell),
    carbon: matteUV(rim),
    trim: mergeGeometries([liner, base, headrest, ...pads, dash, column]),
  }
}
