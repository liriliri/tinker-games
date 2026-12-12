import {
  DESIGN_HEIGHT,
  DESIGN_WIDTH,
  LEFT_PANEL_X,
  MARGIN,
  PANEL_GAP,
  PANEL_WIDTH,
} from '../lib/layout'

/** Only one paddle power-up is active at a time, exactly like the classic. */
export type PaddleMode =
  'normal' | 'grow' | 'mini' | 'twin' | 'phantom' | 'laser' | 'attach'

export type PowerUpKind =
  | 'divide'
  | 'eight'
  | 'blaster'
  | 'slow'
  | 'fast'
  | 'attach'
  | 'twin'
  | 'mini'
  | 'grow'
  | 'laser'
  | 'phantom'
  | 'catcher'
  | 'life'
  | 'flash'
  | 'x2'
  | 'x3'

export type CritterKind =
  'drifter' | 'darter' | 'breaker' | 'exploder' | 'bricklayer'

export type BrickKind =
  | 'normal'
  | 'tough'
  | 'solid'
  | 'phantom'
  | 'bomb'
  | 'plague'
  | 'secret'
  | 'gold'

/** The play field, between the two panels and inside the walls. */
export const WALL = 8
export const FIELD_LEFT = LEFT_PANEL_X + PANEL_WIDTH + PANEL_GAP
export const FIELD_RIGHT = DESIGN_WIDTH - MARGIN - PANEL_WIDTH - PANEL_GAP
export const FIELD_TOP = MARGIN + WALL
/** The bottom is open. */
export const FIELD_BOTTOM = DESIGN_HEIGHT - MARGIN

export const BRICK_COLS = 14
export const BRICK_W = 42
export const BRICK_H = 22
export const BRICK_GAP = 4
export const BRICK_ROW_STEP = 26
export const BRICK_LEFT =
  FIELD_LEFT +
  (FIELD_RIGHT -
    FIELD_LEFT -
    (BRICK_COLS * BRICK_W + (BRICK_COLS - 1) * BRICK_GAP)) /
    2
/** Centre of the first brick row. */
export const BRICK_TOP = FIELD_TOP + 14
export const MAX_BRICK_ROWS = 16

export const PADDLE_W = 124
export const PADDLE_H = 14
export const PADDLE_Y = FIELD_BOTTOM - 64
export const PADDLE_SPEED = 620

export const BALL_RADIUS = 7
export const BASE_BALL_SPEED = 330
export const MAX_BALLS = 48
/** A mini ball thrown off by a Breaker lives this long. */
export const MINI_BALL_LIFE = 4
export const MINI_BALL_RADIUS = 5

/** Height of the catcher field that saves a ball. */
export const CATCHER_Y = FIELD_BOTTOM - 12
export const CATCHER_SAVES = 3

export const LASER_SPEED = 760
export const LASER_COOLDOWN = 0.28

export const POWER_UP_SIZE = 26
export const POWER_UP_FALL_SPEED = 118

export const START_LIVES = 3
export const MAX_LIVES_SHOWN = 7
export const EXTRA_LIFE_STEP = 25000
export const LEVEL_COUNT = 200

export const MULTIPLIER_DURATION = 20
export const MAX_MULTIPLIER = 15
export const BLASTER_DURATION = 12
export const SLOW_FACTOR = 0.7
export const FAST_FACTOR = 1.3
export const SHATTER_DURATION = 6

export const PHANTOM_RESPAWN = 6

export const SCORE = {
  brick: 50,
  toughHit: 10,
  toughBreak: 50,
  bomb: 50,
  plague: 50,
  gold: 250,
  critter: 10,
  powerUp: 100,
  survivor: 1000,
  completion: 5000,
  oneMinute: 4000,
  twoMinute: 1000,
} as const

/**
 * One fixed pace for every run: the ball is a little quicker than the
 * classic and the paddle keeps up with it, so a stage runs brisk instead of
 * crawling. The paddle stays comfortably ahead of the ball, otherwise a
 * fast ball would be uncatchable on the keyboard.
 */
export const BALL_SPEED_FACTOR = 1.09
export const PADDLE_SPEED_FACTOR = 0.95

/** Points a broken brick is worth. */
export function brickScore(kind: BrickKind): number {
  switch (kind) {
    case 'tough':
      return SCORE.toughBreak
    case 'bomb':
      return SCORE.bomb
    case 'plague':
      return SCORE.plague
    case 'gold':
      return SCORE.gold
    default:
      return SCORE.brick
  }
}

/** The letter a falling power-up wears, the way the classic showed them. */
export const POWER_UP_LETTER: Record<PowerUpKind, string> = {
  divide: 'D',
  eight: '8',
  blaster: 'B',
  slow: 'S',
  fast: 'F',
  attach: 'A',
  twin: 'T',
  mini: 'M',
  grow: 'G',
  laser: 'L',
  phantom: 'P',
  catcher: 'C',
  life: '\u2605',
  flash: '\u26A1',
  x2: '2x',
  x3: '3x',
}

/** Power-ups that make the game harder wear a warning colour. */
export const POWER_UP_BAD: Record<PowerUpKind, boolean> = {
  divide: false,
  eight: false,
  blaster: false,
  slow: false,
  fast: true,
  attach: false,
  twin: false,
  mini: true,
  grow: false,
  laser: false,
  phantom: true,
  catcher: false,
  life: false,
  flash: false,
  x2: false,
  x3: false,
}
