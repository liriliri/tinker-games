import { PIECE_I, PIECE_O, type PieceType } from './tetromino'
import type { Cell } from './tetromino'

export type Rotation = 0 | 1 | 2 | 3

// Guideline wall kick data, written with y pointing up; the board grows
// downwards so every y is mirrored when the table is applied.
const KICKS_JLSTZ: Record<string, number[][]> = {
  '0>1': [
    [0, 0],
    [-1, 0],
    [-1, -1],
    [0, 2],
    [-1, 2],
  ],
  '1>0': [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, -2],
    [1, -2],
  ],
  '1>2': [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, -2],
    [1, -2],
  ],
  '2>1': [
    [0, 0],
    [-1, 0],
    [-1, -1],
    [0, 2],
    [-1, 2],
  ],
  '2>3': [
    [0, 0],
    [1, 0],
    [1, -1],
    [0, 2],
    [1, 2],
  ],
  '3>2': [
    [0, 0],
    [-1, 0],
    [-1, 1],
    [0, -2],
    [-1, -2],
  ],
  '3>0': [
    [0, 0],
    [-1, 0],
    [-1, 1],
    [0, -2],
    [-1, -2],
  ],
  '0>3': [
    [0, 0],
    [1, 0],
    [1, -1],
    [0, 2],
    [1, 2],
  ],
}

const KICKS_I: Record<string, number[][]> = {
  '0>1': [
    [0, 0],
    [-2, 0],
    [1, 0],
    [-2, 1],
    [1, -2],
  ],
  '1>0': [
    [0, 0],
    [2, 0],
    [-1, 0],
    [2, -1],
    [-1, 2],
  ],
  '1>2': [
    [0, 0],
    [-1, 0],
    [2, 0],
    [-1, -2],
    [2, 1],
  ],
  '2>1': [
    [0, 0],
    [1, 0],
    [-2, 0],
    [1, 2],
    [-2, -1],
  ],
  '2>3': [
    [0, 0],
    [2, 0],
    [-1, 0],
    [2, -1],
    [-1, 2],
  ],
  '3>2': [
    [0, 0],
    [-2, 0],
    [1, 0],
    [-2, 1],
    [1, -2],
  ],
  '3>0': [
    [0, 0],
    [1, 0],
    [-2, 0],
    [1, 2],
    [-2, -1],
  ],
  '0>3': [
    [0, 0],
    [-1, 0],
    [2, 0],
    [-1, -2],
    [2, 1],
  ],
}

function kickTable(type: PieceType, from: Rotation, to: Rotation): number[][] {
  if (type === PIECE_O) {
    return [[0, 0]]
  }
  const table = type === PIECE_I ? KICKS_I : KICKS_JLSTZ
  return table[`${from}>${to}`] ?? [[0, 0]]
}

interface RotationResult {
  x: number
  y: number
  rotation: Rotation
  kickIndex: number
}

export function tryRotate(
  canPlace: (x: number, y: number) => boolean,
  type: PieceType,
  from: Rotation,
  to: Rotation,
  x: number,
  y: number,
  cellsOf: (rotation: Rotation) => Cell[],
): RotationResult | null {
  const kicks = kickTable(type, from, to)
  const rotated = cellsOf(to)
  for (let i = 0; i < kicks.length; i++) {
    const nx = x + kicks[i][0]
    const ny = y + kicks[i][1]
    let fits = true
    for (const cell of rotated) {
      if (!canPlace(nx + cell.x, ny + cell.y)) {
        fits = false
        break
      }
    }
    if (fits) {
      return { x: nx, y: ny, rotation: to, kickIndex: i }
    }
  }
  return null
}
