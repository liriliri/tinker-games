import type * as THREE from 'three'
import { geometryWithIndex } from './geometry'

const TILE_CELLS = 8
const MAX_HEIGHT_ERROR = 0.75
export const TERRAIN_DETAIL_DISTANCE = 350

/** Coarsen complete grid tiles belonging to one render chunk. */
export function createTerrainLod(
  geometry: THREE.BufferGeometry,
  columns: number,
): THREE.BufferGeometry | undefined {
  const index = geometry.getIndex()
  const position = geometry.getAttribute('position')
  if (!index || index.count < TILE_CELLS ** 2 * 6) return
  const source = index.array
  const rows = position.count / columns

  // A complete grid cell is represented by this exact pair of triangles.
  // Coarse triangles and cells cut by the chunk boundary stay untouched.
  const cellStarts = new Int32Array(position.count).fill(-1)
  for (let i = 0; i + 5 < source.length; i += 3) {
    const a = source[i]
    if (
      source[i + 1] === a + columns &&
      source[i + 2] === a + 1 &&
      source[i + 3] === a + 1 &&
      source[i + 4] === a + columns &&
      source[i + 5] === a + columns + 1
    ) {
      cellStarts[a] = i
      i += 3
    }
  }

  const removed = new Uint8Array(source.length / 3)
  const indices: number[] = []
  const size = TILE_CELLS
  for (let row = 0; row + size < rows; row += size) {
    for (let col = 0; col + size < columns; col += size) {
      const corner = row * columns + col
      if (cellStarts[corner] < 0) continue

      const base = position.getY(corner)
      const dx = position.getX(corner + size) - position.getX(corner)
      const dz = position.getZ(corner + size * columns) - position.getZ(corner)
      const slopeX = (position.getY(corner + size) - base) / dx
      const slopeZ = (position.getY(corner + size * columns) - base) / dz
      let canCoarsen = true
      for (let j = 0; j <= size && canCoarsen; j++) {
        for (let i = 0; i <= size; i++) {
          const vertex = corner + j * columns + i
          const expected =
            base +
            slopeX * (position.getX(vertex) - position.getX(corner)) +
            slopeZ * (position.getZ(vertex) - position.getZ(corner))
          if (
            (i < size && j < size && cellStarts[vertex] < 0) ||
            Math.abs(position.getY(vertex) - expected) > MAX_HEIGHT_ERROR
          ) {
            canCoarsen = false
            break
          }
        }
      }
      if (!canCoarsen) continue

      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const triangle = cellStarts[corner + j * columns + i] / 3
          removed[triangle] = 1
          removed[triangle + 1] = 1
        }
      }

      // Keep every vertex on the tile perimeter so any adjoining tile
      // can switch detail without opening a seam.
      const center = corner + (size / 2) * (columns + 1)
      const edge0 = corner
      const edge1 = corner + size * columns
      const edge2 = corner + size * (columns + 1)
      const edge3 = corner + size
      for (let i = 0; i < size; i++) {
        indices.push(center, edge0 + i * columns, edge0 + (i + 1) * columns)
        indices.push(center, edge1 + i, edge1 + (i + 1))
        indices.push(center, edge2 - i * columns, edge2 - (i + 1) * columns)
        indices.push(center, edge3 - i, edge3 - (i + 1))
      }
    }
  }
  if (indices.length === 0) return

  for (let i = 0; i < source.length; i += 3) {
    if (!removed[i / 3]) indices.push(source[i], source[i + 1], source[i + 2])
  }
  const coarse = geometryWithIndex(geometry, indices)
  coarse.boundingBox = geometry.boundingBox
  coarse.boundingSphere = geometry.boundingSphere
  return coarse
}
