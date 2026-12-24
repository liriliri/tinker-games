import * as THREE from 'three'
import { loft, mergeGeometries } from '../../../../../lib/models/geometry'
import {
  HUB_Z,
  STEERING_WHEEL_SCALE,
  WHEEL_CENTER,
  WHEEL_TILT,
} from '../steering/geometry'
import type { BodySpec } from './body'
import {
  bodySection,
  bodyUV,
  loftSolid,
  matteUV,
  plateGeometry,
  stationAt,
} from './geometry'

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
  // Each loft cell has two triangles. Keep the end caps after the last row.
  const indices = shell.getIndex()!.array
  const faces: number[] = []
  let start = 0
  for (let row = front.length; row < front.length + rows.length - 1; row++) {
    const offset = row * count
    for (let i = start; i < (offset + right) * 6; i++) faces.push(indices[i])
    start = (offset + left) * 6
  }
  for (let i = start; i < indices.length; i++) faces.push(indices[i])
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
  const backrest = plateGeometry(
    [
      [-0.232, 0.232],
      [-0.211, 0.297],
      [-0.186, 0.345],
      [-0.154, 0.384],
      [-0.099, 0.452],
      [-0.052, 0.504],
      [-0.04, 0.54],
      [-0.004, 0.54],
      [-0.064, 0.437],
      [-0.176, 0.232],
    ],
    0.28,
    { bevel: 0.014 },
  )
  const headrest = new THREE.CapsuleGeometry(0.084, 0.28, 3, 12)
  headrest
    .rotateZ(Math.PI / 2)
    .scale(1, 1.3, 0.88)
    .translate(0, 0.565, 0.022)
  const pads = [-1, 1].map((side) =>
    new THREE.CapsuleGeometry(0.037, 0.094, 3, 10)
      .rotateX(Math.PI / 2)
      .scale(1, 1.5, 1)
      .translate(side * 0.214, 0.63, -0.017),
  )
  const dash = new THREE.BoxGeometry(0.32, 0.133, 0.058).translate(
    0,
    0.514,
    -0.69,
  )
  const columnLength = 0.05
  const column = new THREE.CylinderGeometry(0.012, 0.02, columnLength, 16)
    .rotateX(Math.PI / 2)
    .translate(0, 0, HUB_Z * STEERING_WHEEL_SCALE - columnLength / 2)
    .rotateX(WHEEL_TILT)
    .translate(WHEEL_CENTER.x, WHEEL_CENTER.y, WHEEL_CENTER.z)
  return {
    shell: bodyUV(shell),
    carbon: matteUV(rim),
    trim: mergeGeometries([
      liner,
      base,
      backrest,
      headrest,
      ...pads,
      dash,
      column,
    ]),
  }
}
