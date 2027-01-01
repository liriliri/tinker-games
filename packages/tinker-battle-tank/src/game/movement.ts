import {
  COLLIDE_THRESHOLD,
  FIELD_BLOCKS,
  SNOW_SLIDE_DISTANCE,
  SNOW_SPEED_SCALE,
} from './constants'
import { isInField, isTerrainBlocking, tankRect } from './levels/battlefield'
import { moveSpeed } from './tanks'
import type { Direction, Tank } from './types'
import { testCollide } from '../lib/util'
import type { Battle } from './game'

/** How a tank drives: turning, the snow coast and what blocks the way. */
export class Movement {
  private readonly battle: Battle

  constructor(battle: Battle) {
    this.battle = battle
  }

  /** Check room beyond a turn so the half-cell snap cannot wedge the tank against a wall. */
  moveTank(tank: Tank, dt: number, desired: Direction | null) {
    if (tank.spawnProgress < 1) return

    if (!desired) {
      // Short coast after release while still on snow.
      if (tank.slide > 0 && tank.frozenTimeout <= 0 && this.tankOnSnow(tank)) {
        this.driveTank(
          tank,
          Math.min(
            tank.slide,
            (moveSpeed(tank) * SNOW_SPEED_SCALE * dt) / 1000,
          ),
          true,
        )
      } else {
        tank.slide = 0
        tank.moving = false
      }
      return
    }

    if (isPerpendicular(desired, tank.direction)) {
      const snapped = this.pickTurnPosition(tank, desired)
      if (snapped) {
        tank.x = snapped.x
        tank.y = snapped.y
      } else if (
        this.canTankMove(tank, tank.reservedX, tank.reservedY, tank.id)
      ) {
        tank.x = tank.reservedX
        tank.y = tank.reservedY
      }
      tank.direction = desired
      tank.moving = false
      tank.slide = 0
      tank.reservedX = tank.x
      tank.reservedY = tank.y
      return
    }

    if (desired !== tank.direction) {
      tank.direction = desired
    }

    // Frozen tanks can turn but cannot drive (friendly-fire freeze).
    if (tank.frozenTimeout > 0) {
      tank.moving = false
      tank.slide = 0
      return
    }

    const onSnow = this.tankOnSnow(tank)
    const scale = onSnow ? SNOW_SPEED_SCALE : 1
    this.driveTank(tank, (moveSpeed(tank) * scale * dt) / 1000, false)
  }

  /** Advance along facing; `sliding` drains the snow-coast budget. */
  private driveTank(tank: Tank, distance: number, sliding: boolean) {
    if (distance <= 0) {
      tank.moving = false
      if (sliding) tank.slide = 0
      return
    }

    const next = stepPosition(
      { x: tank.x, y: tank.y },
      tank.direction,
      distance,
    )

    if (!this.canTankMove(tank, next.x, next.y, tank.id)) {
      tank.moving = false
      tank.slide = 0
      return
    }

    tank.x = next.x
    tank.y = next.y
    tank.moving = true

    if (sliding) {
      tank.slide = Math.max(0, tank.slide - distance)
      if (!this.tankOnSnow(tank)) tank.slide = 0
    } else {
      tank.slide = this.tankOnSnow(tank) ? SNOW_SLIDE_DISTANCE : 0
    }

    const reserved = this.computeReserved(tank)
    tank.reservedX = reserved.x
    tank.reservedY = reserved.y
  }

  private tankOnSnow(tank: Tank) {
    const col = Math.floor(tank.x + 0.5)
    const row = Math.floor(tank.y + 0.5)
    if (col < 0 || row < 0 || col >= FIELD_BLOCKS || row >= FIELD_BLOCKS) {
      return false
    }
    return !!this.battle.field.snows[row * FIELD_BLOCKS + col]
  }

  private pickTurnPosition(tank: Tank, desired: Direction) {
    const horizontal = tank.direction === 'left' || tank.direction === 'right'
    const coordinate = horizontal ? tank.x : tank.y
    const step = Math.max((moveSpeed(tank) * 16) / 1000, 0.05)
    const candidates = [
      Math.round(coordinate / 0.5) * 0.5,
      Math.floor(coordinate / 0.5) * 0.5,
      Math.ceil(coordinate / 0.5) * 0.5,
      horizontal ? tank.reservedX : tank.reservedY,
    ]

    for (const candidate of candidates) {
      const position = horizontal
        ? { x: candidate, y: tank.y }
        : { x: tank.x, y: candidate }
      if (!this.canTankMove(tank, position.x, position.y, tank.id)) continue
      const ahead = stepPosition(position, desired, step)
      if (!this.canTankMove(tank, ahead.x, ahead.y, tank.id)) continue
      return position
    }
    return null
  }

  /**
   * Snaps the travelling axis to the nearest half cell (reference floor8 /
   * ceil8 / round8), picking a candidate the tank still fits into.
   */
  private computeReserved(tank: Tank) {
    const horizontal = tank.direction === 'left' || tank.direction === 'right'
    const coordinate = horizontal ? tank.x : tank.y
    const floor = Math.floor(coordinate / 0.5) * 0.5
    const ceil = Math.ceil(coordinate / 0.5) * 0.5
    const round = Math.round(coordinate / 0.5) * 0.5

    const atFloor = horizontal
      ? { x: floor, y: tank.y }
      : { x: tank.x, y: floor }
    const atCeil = horizontal ? { x: ceil, y: tank.y } : { x: tank.x, y: ceil }
    const atRound = horizontal
      ? { x: round, y: tank.y }
      : { x: tank.x, y: round }

    const floorOk = this.canTankMove(tank, atFloor.x, atFloor.y, tank.id)
    const ceilOk = this.canTankMove(tank, atCeil.x, atCeil.y, tank.id)
    const roundOk = this.canTankMove(tank, atRound.x, atRound.y, tank.id)

    if (roundOk) return atRound
    if (floorOk) return atFloor
    if (ceilOk) return atCeil
    // Fall back to the current pose rather than a snap inside a wall.
    return { x: tank.x, y: tank.y }
  }

  private canTankMove(tank: Tank, x: number, y: number, ignoreId: number) {
    const rect = tankRect(x, y)
    if (!isInField(rect)) return false

    const eagle = this.battle.field.eagleRect()
    if (eagle && testCollide(eagle, rect, COLLIDE_THRESHOLD)) return false

    if (isTerrainBlocking(this.battle.field, rect, COLLIDE_THRESHOLD)) {
      return false
    }

    for (const other of this.battle.tanks) {
      if (!other.alive || other.id === ignoreId) continue
      if (!isInFront(other, tank)) continue
      const otherRect = tankRect(other.reservedX, other.reservedY)
      if (testCollide(otherRect, rect, COLLIDE_THRESHOLD)) return false
    }

    return true
  }
}

function stepPosition(
  position: { x: number; y: number },
  direction: Direction,
  distance: number,
) {
  switch (direction) {
    case 'up':
      return { x: position.x, y: position.y - distance }
    case 'down':
      return { x: position.x, y: position.y + distance }
    case 'left':
      return { x: position.x - distance, y: position.y }
    default:
      return { x: position.x + distance, y: position.y }
  }
}

function isPerpendicular(a: Direction, b: Direction) {
  const aVertical = a === 'up' || a === 'down'
  const bVertical = b === 'up' || b === 'down'
  return aVertical !== bVertical
}

function isInFront(other: Tank, tank: Tank) {
  switch (tank.direction) {
    case 'left':
      return other.x < tank.x
    case 'right':
      return other.x > tank.x
    case 'up':
      return other.y < tank.y
    default:
      return other.y > tank.y
  }
}
