import { BALL_RADIUS, MINI_BALL_RADIUS } from './constants'

export interface Ball {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  /** Parked on the paddle until the player launches it. */
  attached: boolean
  /** Distance from the paddle centre while attached. */
  offset: number
  /** A red-hot ball burns straight through every brick but the solid ones. */
  blaster: boolean
  /** Thrown off by a Breaker; expires on its own and costs nothing. */
  mini: boolean
  life: number
  /** Last brick a burning ball went through, so it is only broken once. */
  lastBrick: number
  lastHit: number
}

export function createBall(x: number, y: number): Ball {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    radius: BALL_RADIUS,
    attached: false,
    offset: 0,
    blaster: false,
    mini: false,
    life: Infinity,
    lastBrick: -1,
    lastHit: -99,
  }
}

export function createMiniBall(
  x: number,
  y: number,
  vx: number,
  vy: number,
  life: number,
): Ball {
  return {
    ...createBall(x, y),
    vx,
    vy,
    radius: MINI_BALL_RADIUS,
    mini: true,
    life,
  }
}
