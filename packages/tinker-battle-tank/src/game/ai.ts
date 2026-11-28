import clamp from 'licia/clamp'
import filter from 'licia/filter'
import find from 'licia/find'
import random from 'licia/random'
import sample from 'licia/sample'
import { BRICK_SIZE, FIELD_BLOCKS } from './constants'
import { isTerrainBlocking, testCollide } from './battlefield'
import type { Battlefield } from './battlefield'
import type { Bullet, Direction, Tank } from './types'

export interface AiContext {
  field: Battlefield
  tanks: Tank[]
  bullets: Bullet[]
}

interface AiCommand {
  /** Direction the tank should face, or null to keep the current one. */
  direction: Direction | null
  fire: boolean
}

const DIRECTIONS: Direction[] = ['up', 'down', 'left', 'right']

const DIR_VECTORS: Record<Direction, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
}

/** How often the bot checks whether its path still works, in milliseconds. */
const THINK_INTERVAL = 320
/** How long to keep chasing one goal before picking another. */
const GOAL_COMMIT_MS = 2400
/** How long a bot may stay stuck before it looks for a new route. */
const STUCK_TIMEOUT = 550
/** Minimum delay between two shots, in milliseconds. */
const FIRE_COOLDOWN = 420
/** How often to re-roll a nervous / idle spray shot. */
const WILD_FIRE_INTERVAL = 380
/** Baseline chance to spray with no target in sight. */
const IDLE_FIRE_CHANCE = 0.28
/** Spray chance when a player is within `NEAR_PLAYER_DIST` cells. */
const NEAR_FIRE_CHANCE = 0.7
/** Distance (cells) at which nervous spraying ramps up. */
const NEAR_PLAYER_DIST = 5.5
/** How long to keep committing to an axis while approaching a waypoint. */
const AXIS_COMMIT_MS = 420
/** Ignore wander goals that are only a hop away — they cause ping-pong. */
const MIN_GOAL_DISTANCE = 3
/**
 * If the tank keeps moving but barely leaves this area, treat it as looping
 * and force a fresh goal.
 */
const LOOP_WINDOW_MS = 1500
const LOOP_PROGRESS_MIN = 0.75

interface Cell {
  col: number
  row: number
}

/**
 * A simple but effective tank AI.
 *
 * The bot navigates a 13x13 grid of cells: it picks a goal (the eagle base, a
 * player, or a random spot), finds a path with a breadth first search and then
 * walks it, firing whenever a target lines up. Goals are held for a while so
 * the tank does not reverse every think tick.
 */
export class BotBrain {
  private path: Cell[] = []
  private pathIndex = 0
  private thinkTimer = 0
  private goalTimer = 0
  private fireTimer = 0
  private wildFireTimer = 0
  private stuckTimer = 0
  private lastX = 0
  private lastY = 0
  /** Anchor for detecting "busy but going nowhere" loops. */
  private loopOriginX = 0
  private loopOriginY = 0
  private loopTimer = 0
  private loopMoved = false
  /** Held facing while escaping a jam — never re-rolled every frame. */
  private heldDirection: Direction | null = null
  private axisCommit: 'x' | 'y' | null = null
  private axisCommitTimer = 0
  private goal: Cell = { col: 6, row: 6 }

  constructor(private readonly tank: Tank) {
    this.lastX = tank.x
    this.lastY = tank.y
    this.loopOriginX = tank.x
    this.loopOriginY = tank.y
  }

  update(dt: number, ctx: AiContext): AiCommand {
    this.thinkTimer -= dt
    this.fireTimer -= dt
    this.wildFireTimer -= dt
    if (this.goalTimer > 0) this.goalTimer -= dt
    if (this.axisCommitTimer > 0) this.axisCommitTimer -= dt

    this.updateStuck(dt)
    const looping = this.updateLoop(dt)

    if (this.stuckTimer > STUCK_TIMEOUT || looping) {
      this.forceNewPlan(ctx, true)
    } else if (this.thinkTimer <= 0) {
      this.thinkTimer = THINK_INTERVAL
      this.replan(ctx)
    } else if (this.path.length === 0 && !this.heldDirection) {
      // Path finished or never set — plan once, don't thrash every frame.
      this.thinkTimer = THINK_INTERVAL
      this.replan(ctx)
    } else if (this.path.length > 0 && !this.isNextWaypointClear(ctx)) {
      // Another tank / fresh debris blocked the next cell — repath, keep goal.
      this.repath(ctx)
    }

    const direction = this.steer()
    const fire = this.shouldFire(ctx, direction)

    return { direction, fire }
  }

  /** Resets the plan, e.g. after the tank has been knocked around. */
  reset() {
    this.path = []
    this.pathIndex = 0
    this.stuckTimer = 0
    this.goalTimer = 0
    this.heldDirection = null
    this.axisCommit = null
    this.resetLoopAnchor()
  }

  private updateStuck(dt: number) {
    const moved =
      Math.abs(this.tank.x - this.lastX) + Math.abs(this.tank.y - this.lastY)
    if (moved < 1e-4) {
      this.stuckTimer += dt
    } else {
      this.stuckTimer = 0
      this.lastX = this.tank.x
      this.lastY = this.tank.y
      this.loopMoved = true
      // Clear an escape hold only after we actually travelled a bit.
      if (moved > 0.25) {
        this.heldDirection = null
      }
    }
  }

  /**
   * True when the tank has been active but barely left its neighbourhood —
   * typical left/right bounce against a corridor or another bot.
   */
  private updateLoop(dt: number): boolean {
    this.loopTimer += dt
    if (this.loopTimer < LOOP_WINDOW_MS) return false

    const net =
      Math.abs(this.tank.x - this.loopOriginX) +
      Math.abs(this.tank.y - this.loopOriginY)
    const looping = this.loopMoved && net < LOOP_PROGRESS_MIN
    this.resetLoopAnchor()
    return looping
  }

  private resetLoopAnchor() {
    this.loopOriginX = this.tank.x
    this.loopOriginY = this.tank.y
    this.loopTimer = 0
    this.loopMoved = false
  }

  private forceNewPlan(ctx: AiContext, escape: boolean) {
    this.path = []
    this.pathIndex = 0
    this.axisCommit = null
    this.stuckTimer = 0
    this.goalTimer = 0
    this.thinkTimer = THINK_INTERVAL
    this.resetLoopAnchor()
    if (escape) {
      this.heldDirection = this.pickEscapeDirection(ctx)
    }
    this.replan(ctx)
  }

  private replan(ctx: AiContext) {
    const needNewGoal =
      this.goalTimer <= 0 ||
      this.path.length === 0 ||
      this.isAtGoal() ||
      !this.isGoalUseful(ctx)

    if (needNewGoal) {
      this.goal = this.pickGoal(ctx)
      this.goalTimer = GOAL_COMMIT_MS
    }

    this.repath(ctx)
  }

  private repath(ctx: AiContext) {
    const start = this.currentCell()
    const path = findPath(ctx, start, this.goal, this.tank.id)
    if (path && path.length > 1) {
      this.path = path
      this.pathIndex = 1
      this.heldDirection = null
      this.axisCommit = null
      return
    }

    this.path = []
    this.pathIndex = 0
    if (!this.heldDirection) {
      this.heldDirection = this.pickEscapeDirection(ctx)
    }
    // Goal is unreachable right now — allow a fresh pick soon.
    this.goalTimer = Math.min(this.goalTimer, 400)
  }

  private isAtGoal() {
    const here = this.currentCell()
    return here.col === this.goal.col && here.row === this.goal.row
  }

  private isGoalUseful(ctx: AiContext) {
    return isCellPassable(ctx, this.goal.col, this.goal.row, this.tank.id)
  }

  private isNextWaypointClear(ctx: AiContext) {
    const next = this.path[this.pathIndex]
    if (!next) return true
    return isCellPassable(ctx, next.col, next.row, this.tank.id)
  }

  private currentCell(): Cell {
    return {
      col: clamp(Math.round(this.tank.x), 0, FIELD_BLOCKS - 1),
      row: clamp(Math.round(this.tank.y), 0, FIELD_BLOCKS - 1),
    }
  }

  private pickGoal(ctx: AiContext): Cell {
    const here = this.currentCell()
    const roll = random(0, 1, true)

    if (roll < 0.4 && ctx.field.eagle) {
      const spot = pickCellNear(ctx, ctx.field.eagle, 3, this.tank.id)
      if (spot && cellDistance(here, spot) >= 1) return spot
    }

    if (roll < 0.75) {
      const target = find(
        ctx.tanks,
        (t) => t.side === 'player' && t.alive && t.id !== this.tank.id,
      )
      if (target) {
        const spot = pickCellNear(
          ctx,
          { x: target.x, y: target.y },
          2,
          this.tank.id,
          target.id,
        )
        if (spot && cellDistance(here, spot) >= 1) return spot
      }
    }

    return pickRandomCell(ctx, this.tank.id, here, MIN_GOAL_DISTANCE)
  }

  /** Prefers open neighbours; falls back to a random facing when boxed in. */
  private pickEscapeDirection(ctx: AiContext): Direction {
    const start = this.currentCell()
    const open = filter(DIRECTIONS, (direction) => {
      const [dx, dy] = DIR_VECTORS[direction]
      return isCellPassable(ctx, start.col + dx, start.row + dy, this.tank.id)
    })
    // Prefer not reversing immediately so we don't flicker on the same wall.
    const preferred = filter(
      open,
      (direction) => direction !== opposite(this.tank.direction),
    )
    const pool =
      preferred.length > 0
        ? preferred
        : open.length > 0
          ? open
          : filter(DIRECTIONS, (direction) => direction !== this.tank.direction)
    return sample(pool.length > 0 ? pool : DIRECTIONS, 1)[0]
  }

  /** Chooses the direction that advances the bot along its path. */
  private steer(): Direction | null {
    if (this.heldDirection) {
      return this.heldDirection
    }

    if (this.path.length === 0) {
      // Keep current facing until the next think/stuck tick assigns a hold.
      return this.tank.direction
    }

    const next = this.path[this.pathIndex]
    if (!next) {
      this.path = []
      return this.tank.direction
    }

    const dx = next.col - this.tank.x
    const dy = next.row - this.tank.y

    // Snap to the next waypoint when we are close enough.
    if (Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08) {
      this.pathIndex += 1
      this.axisCommit = null
      if (this.pathIndex >= this.path.length) {
        this.path = []
        this.goalTimer = 0
        this.thinkTimer = 0
        return this.tank.direction
      }
      return this.steer()
    }

    // Commit to one axis so near-diagonal waypoints don't flip facing each frame.
    if (!this.axisCommit || this.axisCommitTimer <= 0) {
      this.axisCommit = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
      this.axisCommitTimer = AXIS_COMMIT_MS
    } else if (this.axisCommit === 'x' && Math.abs(dx) < 0.08) {
      this.axisCommit = 'y'
      this.axisCommitTimer = AXIS_COMMIT_MS
    } else if (this.axisCommit === 'y' && Math.abs(dy) < 0.08) {
      this.axisCommit = 'x'
      this.axisCommitTimer = AXIS_COMMIT_MS
    }

    let desired: Direction =
      this.axisCommit === 'x'
        ? dx > 0
          ? 'right'
          : 'left'
        : dy > 0
          ? 'down'
          : 'up'

    // Prefer finishing the other residual axis over an immediate U-turn.
    if (desired === opposite(this.tank.direction)) {
      if (this.axisCommit === 'x' && Math.abs(dy) >= 0.08) {
        desired = dy > 0 ? 'down' : 'up'
        this.axisCommit = 'y'
        this.axisCommitTimer = AXIS_COMMIT_MS
      } else if (this.axisCommit === 'y' && Math.abs(dx) >= 0.08) {
        desired = dx > 0 ? 'right' : 'left'
        this.axisCommit = 'x'
        this.axisCommitTimer = AXIS_COMMIT_MS
      }
    }

    return desired
  }

  private shouldFire(ctx: AiContext, direction: Direction | null): boolean {
    if (this.fireTimer > 0) return false

    const facing = direction ?? this.tank.direction
    // Don't shoot teammates in the same lane.
    if (hasFriendlyAhead(ctx, this.tank, facing)) return false

    // Shoot when a player or the eagle is in this lane (clear shot or bricks
    // to punch through — never waste ammo into steel / river).
    if (this.hasShootableTarget(ctx, facing)) {
      this.fireTimer = FIRE_COOLDOWN
      return true
    }

    // Stuck against breakable brick — clear a hole instead of sitting idle.
    if (
      this.stuckTimer > STUCK_TIMEOUT * 0.45 &&
      hasBreakableBrickAhead(ctx, this.tank, facing, 1.2)
    ) {
      this.fireTimer = FIRE_COOLDOWN
      return true
    }

    // Occasional spray; more nervous when a player is nearby.
    if (this.wildFireTimer > 0) return false
    this.wildFireTimer = WILD_FIRE_INTERVAL
    if (random(0, 1, true) < this.wildFireChance(ctx)) {
      this.fireTimer = FIRE_COOLDOWN
      return true
    }

    return false
  }

  private wildFireChance(ctx: AiContext) {
    const dist = nearestPlayerDistance(ctx, this.tank)
    if (dist >= NEAR_PLAYER_DIST) return IDLE_FIRE_CHANCE
    // Closer → more trigger-happy, still below "always fire".
    const near = 1 - dist / NEAR_PLAYER_DIST
    return (
      IDLE_FIRE_CHANCE + (NEAR_FIRE_CHANCE - IDLE_FIRE_CHANCE) * near * near
    )
  }

  /**
   * True when a player / eagle sits in the facing lane and the first solid
   * thing along that ray is either nothing or breakable brick.
   */
  private hasShootableTarget(ctx: AiContext, facing: Direction) {
    const aim = this.findAimPoint(ctx, facing)
    if (!aim) return false
    return canShootToward(
      ctx,
      this.tank.x + 0.5,
      this.tank.y + 0.5,
      aim.x,
      aim.y,
    )
  }

  private findAimPoint(ctx: AiContext, facing: Direction) {
    const [vx, vy] = DIR_VECTORS[facing]
    const tank = this.tank

    const player = find(ctx.tanks, (other) => {
      if (!other.alive || other.side !== 'player' || other.id === tank.id) {
        return false
      }
      const dx = other.x - tank.x
      const dy = other.y - tank.y
      return (
        (vx === 0 && Math.abs(dx) < 0.6 && Math.sign(dy) === vy) ||
        (vy === 0 && Math.abs(dy) < 0.6 && Math.sign(dx) === vx)
      )
    })
    if (player) return { x: player.x + 0.5, y: player.y + 0.5 }

    const eagle = ctx.field.eagle
    if (!eagle) return null
    const dx = eagle.x - tank.x
    const dy = eagle.y - tank.y
    const aligned =
      (vx === 0 && Math.abs(dx) < 0.6 && Math.sign(dy) === vy) ||
      (vy === 0 && Math.abs(dy) < 0.6 && Math.sign(dx) === vx)
    if (!aligned) return null
    return { x: eagle.x + 0.5, y: eagle.y + 0.5 }
  }
}

/** Manhattan distance to the nearest living player, or a large number. */
function nearestPlayerDistance(ctx: AiContext, tank: Tank) {
  let best = Number.POSITIVE_INFINITY
  for (const other of ctx.tanks) {
    if (!other.alive || other.side !== 'player' || other.id === tank.id)
      continue
    const dist = Math.abs(other.x - tank.x) + Math.abs(other.y - tank.y)
    if (dist < best) best = dist
  }
  return best
}

/** True when a same-side tank sits ahead in the facing lane. */
function hasFriendlyAhead(ctx: AiContext, tank: Tank, facing: Direction) {
  const [vx, vy] = DIR_VECTORS[facing]
  for (const other of ctx.tanks) {
    if (!other.alive || other.id === tank.id || other.side !== tank.side) {
      continue
    }
    const dx = other.x - tank.x
    const dy = other.y - tank.y
    const aligned =
      (vx === 0 && Math.abs(dx) < 0.7 && Math.sign(dy) === vy) ||
      (vy === 0 && Math.abs(dy) < 0.7 && Math.sign(dx) === vx)
    if (aligned) return true
  }
  return false
}

/**
 * Walk the ray to the aim point. Shoot if the path is open, or if the first
 * blocker is brick (clearable). Abort on steel / river — ammo would be wasted.
 */
function canShootToward(
  ctx: AiContext,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
) {
  const dist = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY))
  const steps = Math.ceil(dist * 8)
  if (steps === 0) return true

  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps
    const x = fromX + (toX - fromX) * t
    const y = fromY + (toY - fromY) * t
    const kind = probeTerrain(ctx.field, x, y)
    // Steel / river stop the bullet for good — don't bother firing.
    if (kind === 'steel' || kind === 'river') return false
  }
  // Open lane or only bricks in between — both worth a shot.
  return true
}

/** Sample what solid sits at a world point (tank centres use cell coords). */
function probeTerrain(
  field: Battlefield,
  x: number,
  y: number,
): 'none' | 'brick' | 'steel' | 'river' {
  const rect = { x, y, width: 0.001, height: 0.001 }
  let hit: 'none' | 'brick' | 'steel' | 'river' = 'none'
  field.forEachBrick(rect, (index) => {
    if (hit !== 'none' || !field.bricks[index]) return
    if (testCollide(field.brickRect(index), rect)) hit = 'brick'
  })
  if (hit !== 'none') return hit
  field.forEachSteel(rect, (index) => {
    if (hit !== 'none' || !field.steels[index]) return
    if (testCollide(field.steelRect(index), rect)) hit = 'steel'
  })
  if (hit !== 'none') return hit
  field.forEachCell(rect, (index) => {
    if (hit !== 'none' || !field.rivers[index]) return
    if (testCollide(field.cellRect(index), rect)) hit = 'river'
  })
  return hit
}

/** True when breakable brick sits within `range` cells in the facing direction. */
function hasBreakableBrickAhead(
  ctx: AiContext,
  tank: Tank,
  facing: Direction,
  range: number,
) {
  const [vx, vy] = DIR_VECTORS[facing]
  const cx = tank.x + 0.5
  const cy = tank.y + 0.5
  const steps = Math.ceil(range / BRICK_SIZE)
  for (let i = 1; i <= steps; i += 1) {
    const x = cx + vx * i * BRICK_SIZE
    const y = cy + vy * i * BRICK_SIZE
    const kind = probeTerrain(ctx.field, x, y)
    if (kind === 'brick') return true
    if (kind === 'steel' || kind === 'river') return false
  }
  return false
}

/** True when a tank can stand with its top-left corner at (col, row). */
function isCellPassable(
  ctx: AiContext,
  col: number,
  row: number,
  selfId: number,
  ignoreId = -1,
) {
  if (col < 0 || col >= FIELD_BLOCKS || row < 0 || row >= FIELD_BLOCKS)
    return false

  const rect = { x: col, y: row, width: 1, height: 1 }
  if (isTerrainBlocking(ctx.field, rect)) return false

  for (const tank of ctx.tanks) {
    if (!tank.alive || tank.id === selfId || tank.id === ignoreId) continue
    if (testCollide({ x: tank.x, y: tank.y, width: 1, height: 1 }, rect))
      return false
  }

  return true
}

/**
 * Breadth first search over the cell grid.
 *
 * Returns the path from `start` to `goal` (both included) or null when no
 * route exists.
 */
function findPath(
  ctx: AiContext,
  start: Cell,
  goal: Cell,
  selfId: number,
): Cell[] | null {
  if (start.col === goal.col && start.row === goal.row) return [start]

  const key = (col: number, row: number) => row * FIELD_BLOCKS + col
  const previous = new Int32Array(FIELD_BLOCKS * FIELD_BLOCKS).fill(-1)
  const visited = new Uint8Array(FIELD_BLOCKS * FIELD_BLOCKS)

  const queue: Cell[] = [start]
  visited[key(start.col, start.row)] = 1

  while (queue.length > 0) {
    const current = queue.shift()!
    if (current.col === goal.col && current.row === goal.row) {
      const path: Cell[] = []
      let node: Cell | undefined = current
      while (node) {
        path.unshift(node)
        if (node.col === start.col && node.row === start.row) break
        const prev: number = previous[key(node.col, node.row)]
        if (prev < 0) break
        node = {
          col: prev % FIELD_BLOCKS,
          row: Math.floor(prev / FIELD_BLOCKS),
        }
      }
      return path
    }

    for (const direction of DIRECTIONS) {
      const [dx, dy] = DIR_VECTORS[direction]
      const col = current.col + dx
      const row = current.row + dy
      if (col < 0 || col >= FIELD_BLOCKS || row < 0 || row >= FIELD_BLOCKS)
        continue
      const cellKey = key(col, row)
      if (visited[cellKey]) continue
      if (!isCellPassable(ctx, col, row, selfId)) continue
      visited[cellKey] = 1
      previous[cellKey] = key(current.col, current.row)
      queue.push({ col, row })
    }
  }

  return null
}

function opposite(direction: Direction): Direction {
  switch (direction) {
    case 'up':
      return 'down'
    case 'down':
      return 'up'
    case 'left':
      return 'right'
    default:
      return 'left'
  }
}

function cellDistance(a: Cell, b: Cell) {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row)
}

/** Picks a passable cell within `radius` of the given point. */
function pickCellNear(
  ctx: AiContext,
  point: { x: number; y: number },
  radius: number,
  selfId: number,
  ignoreId = -1,
): Cell | null {
  const centreCol = Math.round(point.x)
  const centreRow = Math.round(point.y)
  const candidates: Cell[] = []

  for (let row = centreRow - radius; row <= centreRow + radius; row += 1) {
    for (let col = centreCol - radius; col <= centreCol + radius; col += 1) {
      if (col < 0 || col >= FIELD_BLOCKS || row < 0 || row >= FIELD_BLOCKS)
        continue
      if (!isCellPassable(ctx, col, row, selfId, ignoreId)) continue
      candidates.push({ col, row })
    }
  }

  if (candidates.length === 0) return null
  return sample(candidates, 1)[0]
}

/**
 * Picks a random passable cell, preferring ones at least `minDistance` away
 * so the bot does not immediately U-turn for a neighbour tile.
 */
function pickRandomCell(
  ctx: AiContext,
  selfId: number,
  from: Cell,
  minDistance: number,
): Cell {
  const far: Cell[] = []
  const any: Cell[] = []
  for (let row = 0; row < FIELD_BLOCKS; row += 1) {
    for (let col = 0; col < FIELD_BLOCKS; col += 1) {
      if (!isCellPassable(ctx, col, row, selfId)) continue
      const cell = { col, row }
      any.push(cell)
      if (cellDistance(from, cell) >= minDistance) far.push(cell)
    }
  }
  const pool = far.length > 0 ? far : any
  if (pool.length === 0) return { col: 6, row: 6 }
  return sample(pool, 1)[0]
}
