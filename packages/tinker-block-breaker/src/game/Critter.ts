import {
  BRICK_COLS,
  BRICK_GAP,
  BRICK_H,
  BRICK_LEFT,
  BRICK_ROW_STEP,
  BRICK_TOP,
  BRICK_W,
  FIELD_LEFT,
  FIELD_RIGHT,
  FIELD_TOP,
  MAX_BRICK_ROWS,
  PADDLE_Y,
  type CritterKind,
} from './constants'

export interface Critter {
  kind: CritterKind
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  age: number
  /** Countdown to the next change of behaviour. */
  timer: number
  /** True while a darter sits still between swoops. */
  resting: boolean
  alive: boolean
}

const CRITTER_RADIUS = 13

/** Critters float above the bricks but still come down to paddle height. */
const ROAM_TOP = FIELD_TOP + 20
const ROAM_BOTTOM = PADDLE_Y - 12

export function createCritter(
  kind: CritterKind,
  x: number,
  y: number,
  random: () => number,
): Critter {
  const angle = random() * Math.PI * 2
  const speed = SPEED[kind]
  return {
    kind,
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: CRITTER_RADIUS,
    age: 0,
    timer: 1 + random() * 2,
    resting: false,
    alive: true,
  }
}

const SPEED: Record<CritterKind, number> = {
  drifter: 46,
  darter: 200,
  breaker: 62,
  exploder: 40,
  bricklayer: 55,
}

/** How far a darter travels in one swoop, in seconds. */
const DART_TIME = 0.55

/**
 * Moves a critter for one frame. A bricklayer that settles returns the cell
 * it turned into a brick, so the engine can build it.
 */
export function stepCritter(
  critter: Critter,
  dt: number,
  random: () => number,
): { row: number; col: number } | null {
  critter.age += dt
  critter.timer -= dt

  switch (critter.kind) {
    case 'darter':
      if (critter.timer <= 0) {
        if (critter.resting) {
          const angle = random() * Math.PI * 2
          critter.vx = Math.cos(angle) * SPEED.darter
          critter.vy = Math.sin(angle) * SPEED.darter
          critter.resting = false
          critter.timer = DART_TIME
        } else {
          critter.resting = true
          critter.timer = 0.6 + random() * 1.2
        }
      }
      break
    case 'breaker':
    case 'exploder':
      if (critter.timer <= 0) {
        const angle = Math.atan2(critter.vy, critter.vx) + (random() - 0.5) * 2
        const speed = SPEED[critter.kind]
        critter.vx = Math.cos(angle) * speed
        critter.vy = Math.sin(angle) * speed
        critter.timer = 1 + random() * 1.6
      }
      break
    case 'drifter':
      // A slow weave keeps a drifter from retracing the same line.
      critter.vx += Math.sin(critter.age * 1.7) * 40 * dt
      break
    case 'bricklayer':
      if (critter.timer <= 0) {
        critter.timer = 4 + random() * 5
        const cell = cellUnder(critter)
        if (cell) return cell
      }
      break
  }

  if (critter.kind === 'darter' && critter.resting) return null

  critter.x += critter.vx * dt
  critter.y += critter.vy * dt

  if (critter.x < FIELD_LEFT + critter.radius) {
    critter.x = FIELD_LEFT + critter.radius
    critter.vx = Math.abs(critter.vx)
  } else if (critter.x > FIELD_RIGHT - critter.radius) {
    critter.x = FIELD_RIGHT - critter.radius
    critter.vx = -Math.abs(critter.vx)
  }

  if (critter.y < ROAM_TOP + critter.radius) {
    critter.y = ROAM_TOP + critter.radius
    critter.vy = Math.abs(critter.vy)
  } else if (critter.y > ROAM_BOTTOM) {
    critter.y = ROAM_BOTTOM
    critter.vy = -Math.abs(critter.vy)
  }

  return null
}

/** The grid cell under a critter, or null when it sits on a seam. */
function cellUnder(critter: Critter): { row: number; col: number } | null {
  const col = Math.floor(
    (critter.x - BRICK_LEFT + BRICK_GAP / 2) / (BRICK_W + BRICK_GAP),
  )
  const row = Math.round((critter.y - BRICK_TOP) / BRICK_ROW_STEP)
  if (col < 0 || col >= BRICK_COLS || row < 0 || row >= MAX_BRICK_ROWS)
    return null

  const top = BRICK_TOP + row * BRICK_ROW_STEP - BRICK_H / 2
  if (critter.y < top || critter.y > top + BRICK_H) return null
  return { row, col }
}
