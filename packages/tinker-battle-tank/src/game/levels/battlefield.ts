import clamp from 'licia/clamp'
import { TankBattlefieldLayout } from 'tinker-share/scenes/tank-battlefield'
import {
  BRICK_GRID,
  BRICK_SIZE,
  FIELD_BLOCKS,
  FIELD_SIZE,
  STEEL_GRID,
  STEEL_SIZE,
} from '../constants'
import type { StageDefinition } from './stages'
import { between, testCollide, type Rect } from '../../lib/util'

export function isInField(rect: Rect) {
  return (
    between(0, rect.x, FIELD_SIZE - rect.width) &&
    between(0, rect.y, FIELD_SIZE - rect.height)
  )
}

/** True when `rect` overlaps any brick, steel, or river tile. */
export function isTerrainBlocking(
  field: Battlefield,
  rect: Rect,
  threshold = 0,
) {
  let blocked = false
  field.forEachBrick(rect, (index) => {
    if (
      !blocked &&
      field.bricks[index] &&
      testCollide(field.brickRect(index), rect, threshold)
    ) {
      blocked = true
    }
  })
  if (blocked) return true
  field.forEachSteel(rect, (index) => {
    if (
      !blocked &&
      field.steels[index] &&
      testCollide(field.steelRect(index), rect, threshold)
    ) {
      blocked = true
    }
  })
  if (blocked) return true
  field.forEachCell(rect, (index) => {
    if (
      !blocked &&
      field.rivers[index] &&
      testCollide(field.cellRect(index), rect, threshold)
    ) {
      blocked = true
    }
  })
  return blocked
}

/** Visit every cell of a uniform grid that intersects `rect`. */
function forEachGridCell(
  rect: Rect,
  cellSize: number,
  grid: number,
  visit: (index: number) => void,
) {
  const col1 = clamp(Math.floor(rect.x / cellSize), 0, grid - 1)
  const col2 = clamp(Math.floor((rect.x + rect.width) / cellSize), 0, grid - 1)
  const row1 = clamp(Math.floor(rect.y / cellSize), 0, grid - 1)
  const row2 = clamp(Math.floor((rect.y + rect.height) / cellSize), 0, grid - 1)
  for (let row = row1; row <= row2; row += 1) {
    for (let col = col1; col <= col2; col += 1) {
      visit(row * grid + col)
    }
  }
}

/**
 * The mutable battlefield: terrain plus the eagle.
 *
 * All coordinates are in cells, with the origin at the top left corner and
 * `y` growing downwards.
 */
export class Battlefield extends TankBattlefieldLayout {
  static override fromStage(stage: StageDefinition) {
    const field = new Battlefield()
    field.parseMap(stage.map)
    return field
  }

  eagleRect(): Rect | null {
    if (!this.eagle) return null
    return { x: this.eagle.x, y: this.eagle.y, width: 1, height: 1 }
  }

  forEachBrick(rect: Rect, visit: (index: number) => void) {
    forEachGridCell(rect, BRICK_SIZE, BRICK_GRID, visit)
  }

  forEachSteel(rect: Rect, visit: (index: number) => void) {
    forEachGridCell(rect, STEEL_SIZE, STEEL_GRID, visit)
  }

  forEachCell(rect: Rect, visit: (index: number) => void) {
    forEachGridCell(rect, 1, FIELD_BLOCKS, visit)
  }

  destroyBrick(index: number) {
    this.bricks[index] = 0
  }

  /**
   * The region the shovel power-up fortifies: a 2×2 cell window centred on the
   * eagle (reference: 32×32 px minus 1 px so edges do not spill).
   */
  eagleSurroundingBox() {
    if (!this.eagle) return null
    return {
      x: this.eagle.x - 0.5,
      y: this.eagle.y - 0.5,
      width: 2 - 1 / 16,
      height: 2 - 1 / 16,
    }
  }
}

export function tankRect(x: number, y: number): Rect {
  return { x, y, width: 1, height: 1 }
}

export function bulletRect(x: number, y: number): Rect {
  return { x, y, width: 3 / 16, height: 3 / 16 }
}
