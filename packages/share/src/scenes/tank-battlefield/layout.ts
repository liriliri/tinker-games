import trim from 'licia/trim'
import {
  BRICK_GRID,
  BRICK_SIZE,
  FIELD_BLOCKS,
  HALF_FIELD,
  STEEL_GRID,
  STEEL_SIZE,
} from './constants'
import type { StageDefinition } from './stages'

export interface GridRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Expands the single hex digit used by the original maps into a 16 bit mask
 * describing which quarter cells of a block are filled.
 */
function parseBrickBits(code: string) {
  if (code.length === 1) {
    const short = parseInt(code, 16)
    let long = 0
    if (0b0001 & short) long += 0xf000
    if (0b0010 & short) long += 0x0f00
    if (0b0100 & short) long += 0x00f0
    if (0b1000 & short) long += 0x000f
    return long
  }
  if (code.length === 4) {
    return parseInt(code, 16)
  }
  return 0
}

/**
 * Maps a quarter cell inside a block to its bit index in the 16 bit mask.
 * The layout matches the original Battle City maps.
 */
function brickBitIndex(row: number, col: number) {
  const part = (row >= 2 ? 2 : 0) + (col >= 2 ? 1 : 0)
  const bit = (row % 2) * 2 + (col % 2)
  const base = [12, 8, 4, 0][part]
  return base + bit
}

export function cellToWorld(x: number, y: number) {
  return { x: x - HALF_FIELD, z: y - HALF_FIELD }
}

/**
 * Pure terrain grid parsed from a Battle City stage map.
 * All coordinates are in cells, with origin at top-left and `y` growing down.
 */
export class TankBattlefieldLayout {
  readonly bricks = new Uint8Array(BRICK_GRID * BRICK_GRID)
  readonly steels = new Uint8Array(STEEL_GRID * STEEL_GRID)
  readonly rivers = new Uint8Array(FIELD_BLOCKS * FIELD_BLOCKS)
  readonly snows = new Uint8Array(FIELD_BLOCKS * FIELD_BLOCKS)
  readonly forests = new Uint8Array(FIELD_BLOCKS * FIELD_BLOCKS)
  eagle: { x: number; y: number } | null = null

  static fromStage(stage: StageDefinition) {
    const layout = new TankBattlefieldLayout()
    layout.parseMap(stage.map)
    return layout
  }

  protected parseMap(map: string[]) {
    for (let row = 0; row < FIELD_BLOCKS; row += 1) {
      const cells = trim(map[row].toLowerCase()).split(/\s+/)
      for (let col = 0; col < FIELD_BLOCKS; col += 1) {
        const item = cells[col] ?? 'X'
        const kind = item[0]
        if (kind === 'b') {
          const bits = parseBrickBits(item.substring(1))
          for (let r = 0; r < 4; r += 1) {
            for (let c = 0; c < 4; c += 1) {
              if ((bits >> brickBitIndex(r, c)) & 1) {
                this.bricks[(row * 4 + r) * BRICK_GRID + (col * 4 + c)] = 1
              }
            }
          }
        } else if (kind === 't') {
          const bits = parseInt(item.substring(1), 16)
          if (bits & 0b0001) this.steels[2 * row * STEEL_GRID + 2 * col] = 1
          if (bits & 0b0010) this.steels[2 * row * STEEL_GRID + 2 * col + 1] = 1
          if (bits & 0b0100)
            this.steels[(2 * row + 1) * STEEL_GRID + 2 * col] = 1
          if (bits & 0b1000)
            this.steels[(2 * row + 1) * STEEL_GRID + 2 * col + 1] = 1
        } else if (kind === 'r') {
          this.rivers[row * FIELD_BLOCKS + col] = 1
        } else if (kind === 'f') {
          this.forests[row * FIELD_BLOCKS + col] = 1
        } else if (kind === 's') {
          this.snows[row * FIELD_BLOCKS + col] = 1
        } else if (kind === 'e') {
          this.eagle = { x: col, y: row }
        }
      }
    }
  }

  brickRect(index: number): GridRect {
    const row = Math.floor(index / BRICK_GRID)
    const col = index % BRICK_GRID
    return {
      x: col * BRICK_SIZE,
      y: row * BRICK_SIZE,
      width: BRICK_SIZE,
      height: BRICK_SIZE,
    }
  }

  steelRect(index: number): GridRect {
    const row = Math.floor(index / STEEL_GRID)
    const col = index % STEEL_GRID
    return {
      x: col * STEEL_SIZE,
      y: row * STEEL_SIZE,
      width: STEEL_SIZE,
      height: STEEL_SIZE,
    }
  }

  cellRect(index: number): GridRect {
    const row = Math.floor(index / FIELD_BLOCKS)
    const col = index % FIELD_BLOCKS
    return { x: col, y: row, width: 1, height: 1 }
  }
}
