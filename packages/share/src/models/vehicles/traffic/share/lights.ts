import {
  BufferGeometry,
  Float32BufferAttribute,
  MathUtils,
  Mesh,
  type MeshPhysicalMaterial,
} from 'three'
import { frontFraction } from './materials/lampMaterial'
import type { Point } from './types'

type LensColumn = [lower: Point, upper: Point]

export function rearLampLens(
  columns: LensColumn[],
  vertical: boolean,
  side: number,
  material: MeshPhysicalMaterial,
) {
  // Allocate UVs by distance along the lens so the same pattern wraps
  // around the corner without stretching where the columns get denser.
  const lengths = [0]
  for (let i = 1; i < columns.length; i++) {
    const [lower, upper] = columns[i]
    const [previousLower, previousUpper] = columns[i - 1]
    const distance = Math.hypot(
      (lower[0] + upper[0] - previousLower[0] - previousUpper[0]) / 2,
      (lower[1] + upper[1] - previousLower[1] - previousUpper[1]) / 2,
      (lower[2] + upper[2] - previousLower[2] - previousUpper[2]) / 2,
    )
    lengths.push(lengths[i - 1] + distance)
  }
  const length = lengths[lengths.length - 1]
  return lampGrid(
    columns,
    vertical ? 16 : 4,
    -side,
    (column) => lengths[column] / length,
    material,
  )
}

export function frontLampLens(
  face: LensColumn[],
  wing: LensColumn[],
  side: number,
  material: MeshPhysicalMaterial,
) {
  return lampGrid(
    [...face, ...wing],
    4,
    side,
    (column) => column < face.length
      ? frontFraction * column / (face.length - 1)
      : frontFraction + (1 - frontFraction) * (column - face.length + 1) / wing.length,
    material,
  )
}

function lampGrid(
  columns: LensColumn[],
  rows: number,
  winding: number,
  columnU: (column: number) => number,
  material: MeshPhysicalMaterial,
) {
  const positions: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  const stride = rows + 1
  for (const [column, [lower, upper]] of columns.entries()) {
    const u = columnU(column)
    for (let row = 0; row <= rows; row++) {
      const v = row / rows
      positions.push(
        MathUtils.lerp(lower[0], upper[0], v),
        MathUtils.lerp(lower[1], upper[1], v),
        MathUtils.lerp(lower[2], upper[2], v),
      )
      uv.push(u, v)
      if (column === 0 || row === 0) continue
      const b = column * stride + row - 1
      const a = b - stride
      if (winding > 0) indices.push(a, a + 1, b, a + 1, b + 1, b)
      else indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return new Mesh(geometry, material)
}
