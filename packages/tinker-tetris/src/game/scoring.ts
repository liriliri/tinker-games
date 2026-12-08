import clamp from 'licia/clamp'
import { BOARD_ROWS, BOARD_WIDTH, COMBO_SEND_CAP } from './constants'
import type { Board } from './board'
import type { Cell } from './tetromino'

export type TSpinKind = 'none' | 'mini' | 'full'

const DIFFICULT_TETRIS = 4

/**
 * Corners of the T's 3x3 box that touch the sticking-out mino, per SRS
 * rotation state (0 spawn, 1 right, 2 flipped, 3 left). The offsets are
 * relative to the T's rotation centre, which is the centre of the 3x3 box.
 */
const T_FRONT_CORNERS: Record<number, [Cell, Cell]> = {
  0: [
    { x: -1, y: -1 },
    { x: 1, y: -1 },
  ],
  1: [
    { x: 1, y: -1 },
    { x: 1, y: 1 },
  ],
  2: [
    { x: -1, y: 1 },
    { x: 1, y: 1 },
  ],
  3: [
    { x: -1, y: -1 },
    { x: -1, y: 1 },
  ],
}

const T_BACK_CORNERS: Record<number, [Cell, Cell]> = {
  0: [
    { x: -1, y: 1 },
    { x: 1, y: 1 },
  ],
  1: [
    { x: -1, y: -1 },
    { x: -1, y: 1 },
  ],
  2: [
    { x: -1, y: -1 },
    { x: 1, y: -1 },
  ],
  3: [
    { x: 1, y: -1 },
    { x: 1, y: 1 },
  ],
}

function filled(board: Board, x: number, y: number): boolean {
  // Walls and the floor count as filled so a T wedged against them still spins.
  if (x < 0 || x >= BOARD_WIDTH || y < 0 || y >= BOARD_ROWS) {
    return true
  }
  return !board.isEmpty(x, y)
}

/**
 * Guideline 3-corner rule: a T-spin needs the last move to be a rotation.
 * `x` and `y` are the top-left of the T's 3x3 bounding box.
 */
export function classifyTSpin(
  board: Board,
  x: number,
  y: number,
  rotation: number,
  lastMoveWasRotation: boolean,
  lastKickIndex: number,
): TSpinKind {
  if (!lastMoveWasRotation) return 'none'
  // The rotation centre of the T is the middle cell of its 3x3 box.
  const cx = x + 1
  const cy = y + 1
  const front = T_FRONT_CORNERS[rotation]
  const back = T_BACK_CORNERS[rotation]
  let frontFilled = 0
  let backFilled = 0
  for (const corner of front) {
    if (filled(board, cx + corner.x, cy + corner.y)) frontFilled++
  }
  for (const corner of back) {
    if (filled(board, cx + corner.x, cy + corner.y)) backFilled++
  }
  if (frontFilled + backFilled < 3) return 'none'
  if (frontFilled === 2) return 'full'
  // The fifth SRS kick moves the T two rows, which always counts as a full spin.
  if (lastKickIndex === 4) return 'full'
  return 'mini'
}

const NORMAL_LINE_POINTS = [0, 100, 300, 500, 800]
// T-spin tables are indexed by lines minus one: a spin with no line cleared
// still scores as a single.
const MINI_TSPIN_POINTS = [100, 200, 400]
const FULL_TSPIN_POINTS = [400, 800, 1200, 1600]
const PERFECT_CLEAR_POINTS = [0, 800, 1200, 1800, 2000]

function isDifficult(lines: number, tSpin: TSpinKind): boolean {
  if (lines >= DIFFICULT_TETRIS) return true
  return tSpin !== 'none' && lines >= 1
}

interface ScoreResult {
  points: number
  difficult: boolean
  b2bApplied: boolean
}

export function scoreForClear(
  lines: number,
  tSpin: TSpinKind,
  level: number,
  b2bActive: boolean,
  comboIndex: number,
): ScoreResult {
  let base = 0
  if (tSpin === 'mini') {
    base = MINI_TSPIN_POINTS[clamp(lines - 1, 0, 2)] ?? 0
  } else if (tSpin === 'full') {
    base = FULL_TSPIN_POINTS[clamp(lines - 1, 0, 3)] ?? 0
  } else {
    base = NORMAL_LINE_POINTS[Math.min(lines, 4)] ?? 0
  }
  const difficult = isDifficult(lines, tSpin)
  const b2bApplied = difficult && b2bActive
  let points = base * level
  if (b2bApplied) {
    points = Math.round(points * 1.5)
  }
  if (lines >= 1) {
    points += 50 * comboIndex * level
  }
  return { points, difficult, b2bApplied }
}

export function perfectClearPoints(lines: number, level: number): number {
  if (lines < 1) return 0
  return (PERFECT_CLEAR_POINTS[lines] ?? 0) * level
}

/**
 * Puyo Puyo Tetris garbage table: single 0, double 1, triple 2, tetris 4,
 * T-spin single 2, double 4, triple 6, mini single 0 / double 1, back-to-back
 * +1, combo bonus of half the combo count, perfect clear a flat 10.
 */
export function attackForClear(
  lines: number,
  tSpin: TSpinKind,
  b2bActive: boolean,
  comboCount: number,
  perfectClear: boolean,
): number {
  if (lines < 1) return 0
  if (perfectClear) return 10
  let base = 0
  if (tSpin === 'mini') {
    base = [0, 0, 1][Math.min(lines, 2)] ?? 0
  } else if (tSpin === 'full') {
    base = [0, 2, 4, 6][Math.min(lines, 3)] ?? 0
  } else {
    base = [0, 0, 1, 2, 4][Math.min(lines, 4)] ?? 0
  }
  let send = base
  if (isDifficult(lines, tSpin) && b2bActive) {
    send += 1
  }
  send += clamp(Math.floor(comboCount / 2), 0, COMBO_SEND_CAP)
  return send
}
