export type PieceType = number

export const PIECE_I: PieceType = 0
export const PIECE_O: PieceType = 1
export const PIECE_T: PieceType = 2
export const PIECE_S: PieceType = 3
export const PIECE_Z: PieceType = 4
export const PIECE_J: PieceType = 5
export const PIECE_L: PieceType = 6

interface PieceDef {
  readonly type: PieceType
  readonly size: number
  /** cells[rotation][row][column] holds 1 for a filled cell. */
  readonly cells: number[][][]
  readonly color: number
  readonly spawnX: number
}

// Clockwise rotation: column `row` of the input becomes row `row`, read bottom-up.
function rotateCw(matrix: number[][]): number[][] {
  return matrix[0].map((_, row) => matrix.map((line) => line[row]).reverse())
}

function buildStates(base: number[][]): number[][][] {
  const states: number[][][] = [base]
  for (let i = 1; i < 4; i++) {
    states.push(rotateCw(states[i - 1]))
  }
  return states
}

// Guideline spawn orientations: J, L and T spawn flat side first, I, S and Z
// spawn in their upper horizontal orientation.
const BASE: number[][][] = [
  [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  [
    [1, 1],
    [1, 1],
  ],
  [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0],
  ],
  [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0],
  ],
  [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0],
  ],
]

const COLORS = [
  0x22d3ee, 0xffd21f, 0xb05cff, 0x4ade4a, 0xff4d6d, 0x3b82f6, 0xff9838,
]

export const PIECES: PieceDef[] = BASE.map((base, type) => ({
  type,
  size: base.length,
  cells: buildStates(base),
  color: COLORS[type],
  spawnX: Math.floor((10 - base.length) / 2),
}))

export interface Cell {
  x: number
  y: number
}

/** Cells of a piece in the given rotation, relative to its bounding box origin. */
export function pieceCells(type: PieceType, rotation: number): Cell[] {
  const def = PIECES[type]
  const matrix = def.cells[((rotation % 4) + 4) % 4]
  const cells: Cell[] = []
  for (let row = 0; row < matrix.length; row++) {
    for (let col = 0; col < matrix.length; col++) {
      if (matrix[row][col]) {
        cells.push({ x: col, y: row })
      }
    }
  }
  return cells
}
