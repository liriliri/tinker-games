import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Point } from './types'

export const rearPlateHalfWidth = 0.218
export const sidePanelStrips = 4
export const sidePanelEnd = 2 + sidePanelStrips
export const shoulderStrips = [2, 2, 2]
export const noseShoulderEnd = sidePanelEnd + shoulderStrips.reduce((sum, count) => sum + count, 0)

export function rearPanel(points: Point[], indices: number[][], start: number) {
  const edge = points.slice(start)
  const last = edge.length - 1
  const spanColumns = 2
  const columns = 3 * spanColumns
  // Stop the full-width grid before the shoulder samples bunch up.
  // Keep those samples only on the shell boundary, where they shape the edge.
  const shoulder = sidePanelEnd
  const faces = indices[2]
  let lower: number[] = []
  for (let row = 0; row <= shoulder; row++) {
    const [left, y, z] = edge[row]
    const right = edge[last - row][0]
    const upper: number[] = []
    // Keep the centre band aligned with the sides of the plate bracket.
    const sections = [left, -rearPlateHalfWidth, rearPlateHalfWidth, right]
    for (let col = 0; col <= columns; col++) {
      const span = Math.min(2, Math.floor(col / spanColumns))
      const t = col / spanColumns - span
      const x = sections[span] + (sections[span + 1] - sections[span]) * t
      upper.push(points.push([x, y, z]) - 1)
      if (row && col) {
        const a = lower[col - 1],
          b = lower[col]
        const c = upper[col - 1],
          d = upper[col]
        faces.push(a, b, c, c, b, d)
      }
    }
    lower = upper
  }
  // Match the denser corner samples along the curved upper boundary.
  const top = edge
    .slice(shoulder + 1, last - shoulder)
    .map((p) => points.push(p) - 1)
  let i = 0
  let j = 0
  while (i < columns || j < top.length - 1) {
    const a = lower[i]
    const b = top[j]
    const nextLower = i < columns ? points[lower[i + 1]][0] : Infinity
    const nextTop = j < top.length - 1 ? points[top[j + 1]][0] : Infinity
    const advanceLower = points[a][0] + nextLower <= points[b][0] + nextTop
    if (advanceLower) faces.push(a, lower[++i], b)
    else faces.push(a, top[++j], b)
  }
}


export function skin(
  rings: Point[][],
  materials: MeshStandardMaterial[],
  finish: (row: number, column: number) => number | undefined,
  openBase = false,
  endCap?:
    ((points: Point[], indices: number[][], start: number) => void) | null,
) {
  const geometry = new BufferGeometry()
  const size = rings[0].length
  const indices = materials.map((): number[] => [])
  for (let row = 0; row < rings.length - 1; row++) {
    for (let column = 0; column < size; column++) {
      const a = row * size + column
      const b = row * size + ((column + 1) % size)
      const material = finish(row, column)
      if (material === undefined) continue
      indices[material].push(a, a + size, b, b, a + size, b + size)
    }
  }
  const points = rings.flat()
  for (const end of openBase ? [rings.length - 1] : [0, rings.length - 1]) {
    if (endCap === null) break
    if (endCap) {
      endCap(points, indices, end * size)
      continue
    }
    const start = points.length
    points.push(...rings[end])
    for (let i = 1; i < size - 1; i++) {
      if (end === 0) indices[0].push(start, start + i, start + i + 1)
      else indices[0].push(start, start + i + 1, start + i)
    }
  }
  let offset = 0
  let totalIndices = 0
  indices.forEach((list, i) => {
    if (list.length) {
      geometry.addGroup(offset, list.length, i)
      totalIndices += list.length
    }
    offset += list.length
  })
  const indexArray = new Uint32Array(totalIndices)
  let write = 0
  for (const list of indices) {
    for (let i = 0; i < list.length; i++) indexArray[write++] = list[i]
  }
  const positions = new Float32Array(points.length * 3)
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    positions[i * 3] = p[0]
    positions[i * 3 + 1] = p[1]
    positions[i * 3 + 2] = p[2]
  }
  geometry.setIndex(new Float32BufferAttribute(indexArray, 1))
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return new Mesh(geometry, materials)
}


export function batch(group: Group) {
  const parts = new Map<MeshStandardMaterial, BufferGeometry[]>()
  for (const mesh of [...group.children]) {
    if (!(mesh instanceof Mesh) || Array.isArray(mesh.material)) continue
    mesh.updateMatrix()
    const source = mesh.geometry
    const geometry = source.index ? source.toNonIndexed() : source
    if (geometry !== source) source.dispose()
    geometry.applyMatrix4(mesh.matrix)
    if (!parts.has(mesh.material)) parts.set(mesh.material, [])
    parts.get(mesh.material)!.push(geometry)
    group.remove(mesh)
  }
  for (const [material, geometries] of parts) {
    const merged = mergeGeometries(geometries)
    for (const geometry of geometries) geometry.dispose()
    if (!merged) throw new Error('Failed to merge traffic geometries')
    group.add(new Mesh(merged, material))
  }
}
