import { BOARD_ROWS, BOARD_WIDTH, EMPTY_CELL } from './constants'
import type { Cell } from './tetromino'

export const GARBAGE_VALUE = 7

export class Board {
  readonly cells = new Int8Array(BOARD_WIDTH * BOARD_ROWS)
  /** Bumped on every mutation so views can redraw lazily. */
  version = 0

  constructor() {
    this.reset()
  }

  reset(): void {
    this.cells.fill(EMPTY_CELL)
    this.version++
  }

  index(x: number, y: number): number {
    return y * BOARD_WIDTH + x
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && x < BOARD_WIDTH && y >= 0 && y < BOARD_ROWS
  }

  get(x: number, y: number): number {
    if (!this.inside(x, y)) return EMPTY_CELL
    return this.cells[this.index(x, y)]
  }

  set(x: number, y: number, value: number): void {
    if (!this.inside(x, y)) return
    this.cells[this.index(x, y)] = value
  }

  isEmpty(x: number, y: number): boolean {
    return this.get(x, y) === EMPTY_CELL
  }

  canPlace(cells: Cell[], x: number, y: number): boolean {
    for (const cell of cells) {
      const px = x + cell.x
      const py = y + cell.y
      if (px < 0 || px >= BOARD_WIDTH || py < 0 || py >= BOARD_ROWS) {
        return false
      }
      if (this.get(px, py) !== EMPTY_CELL) return false
    }
    return true
  }

  lock(cells: Cell[], x: number, y: number, value: number): void {
    for (const cell of cells) {
      this.set(x + cell.x, y + cell.y, value)
    }
    this.version++
  }

  fullRows(): number[] {
    const rows: number[] = []
    for (let y = 0; y < BOARD_ROWS; y++) {
      let full = true
      for (let x = 0; x < BOARD_WIDTH; x++) {
        if (this.get(x, y) === EMPTY_CELL) {
          full = false
          break
        }
      }
      if (full) rows.push(y)
    }
    return rows
  }

  clearRows(rows: number[]): void {
    for (const row of rows) {
      for (let y = row; y > 0; y--) {
        for (let x = 0; x < BOARD_WIDTH; x++) {
          this.set(x, y, this.get(x, y - 1))
        }
      }
      for (let x = 0; x < BOARD_WIDTH; x++) {
        this.set(x, 0, EMPTY_CELL)
      }
    }
    this.version++
  }

  /**
   * Pushes the stack up by `rows` and fills the bottom rows with garbage.
   * Returns true when the stack reached the top of the buffer and overflowed.
   */
  insertGarbage(rows: number, holeColumn: number): boolean {
    if (rows <= 0) return false
    let overflow = false
    for (let y = 0; y < rows && !overflow; y++) {
      for (let x = 0; x < BOARD_WIDTH; x++) {
        if (this.get(x, y) !== EMPTY_CELL) {
          overflow = true
          break
        }
      }
    }
    const shifted = new Int8Array(BOARD_WIDTH * BOARD_ROWS)
    shifted.fill(EMPTY_CELL)
    for (let y = rows; y < BOARD_ROWS; y++) {
      for (let x = 0; x < BOARD_WIDTH; x++) {
        shifted[(y - rows) * BOARD_WIDTH + x] = this.get(x, y)
      }
    }
    for (let y = BOARD_ROWS - rows; y < BOARD_ROWS; y++) {
      for (let x = 0; x < BOARD_WIDTH; x++) {
        if (x !== holeColumn) {
          shifted[y * BOARD_WIDTH + x] = GARBAGE_VALUE
        }
      }
    }
    this.cells.set(shifted)
    this.version++
    return overflow
  }

  isEmptyBoard(): boolean {
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] !== EMPTY_CELL) return false
    }
    return true
  }

  /** Smallest row holding a cell, or BOARD_ROWS when the board is empty. */
  highestOccupiedRow(): number {
    for (let y = 0; y < BOARD_ROWS; y++) {
      for (let x = 0; x < BOARD_WIDTH; x++) {
        if (this.get(x, y) !== EMPTY_CELL) return y
      }
    }
    return BOARD_ROWS
  }
}
