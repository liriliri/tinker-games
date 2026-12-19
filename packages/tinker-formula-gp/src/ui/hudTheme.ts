/** HUD typography, palette and the small maths the widgets share. */

export const F_NUM =
  '"DIN Condensed", "Oswald", "Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", sans-serif'
export const F_UI =
  '"DIN Alternate", "Roboto Condensed", "Helvetica Neue", Helvetica, Arial, sans-serif'

/** The label tier floor. Below this an all-caps grotesque goes soft at 1080p. */
export const LABEL_SIZE = 14
/** Tracking ceiling for labels. Past ~1 px the word gaps collapse. */
export const LABEL_TRACK = 1.0

// ── palette ─────────────────────────────────────────────────────────────────
export const C = {
  text: '#f2f6fa',
  dim: 'rgba(222,232,242,0.66)',
  faint: 'rgba(222,232,242,0.38)',
  edge: 'rgba(255,255,255,0.15)',
  ink: '#0b1a22', // dark type on a light data block
  slate: '#9db4c9', // the neutral data colour
  steel: '#5f8ba8', // slate's darker partner (bars, casings)
  purple: '#c264ff', // sessionBest
  green: '#22e07c', // personalBest / DRS / throttle — the ONE green
  yellow: '#ffd21e',
  red: '#ff3b30',
  cyan: '#33ccff', // RESERVED: the live speed/gear group
  amber: '#ff9a17',
}

/**
 * PANEL_R softens every corner the chamfer does not claim (3 px: not a stamped
 * rectangle, not a rounded button). PANEL_BLUR is the backdrop blur in design
 * px. PANEL_DIM is the brightness the backdrop is knocked down to — that, not
 * the ink alpha, is what gives white numerals contrast over a sunlit sky.
 *
 * The world gets through as the PRODUCT `PANEL_DIM * (1 - bodyAlpha)`, not
 * either alone: 0.62 x (1 - 0.63) = 23 % transmission. Raise one of the pair
 * and you must lower the other.
 */
export const PANEL_R = 3
export const PANEL_BLUR = 6
export const PANEL_DIM = 0.62

/** 8 px base unit, one safe-area inset, one chamfer. Everything derives here. */
export const LAYOUT = {
  U: 8,
  inset: 24,
  cut: 10,
  towerW: 264,
  towerHead: 26,
  towerCol: 15, // the POS / DRIVER / INTERVAL column header
  towerRow: 21,
  towerRows: 5, // window of rows around the player (+ the leader)
  timingW: 252,
  timingH: 160,
  barW: 660,
  barH: 88,
  mini: 168,
  tyreW: 188,
  tyreH: 114,
}

export interface CompoundStyle {
  colour: string
  letter: string
}

export const COMPOUNDS: Record<string, CompoundStyle> = {
  soft: { colour: '#ff2d37', letter: 'S' },
  medium: { colour: '#ffd21e', letter: 'M' },
  hard: { colour: '#eef2f6', letter: 'H' },
  inter: { colour: '#22e07c', letter: 'I' },
  wet: { colour: '#3399ff', letter: 'W' },
}
export const COMPOUND_CYCLE = [
  'soft',
  'medium',
  'hard',
  'medium',
  'soft',
  'hard',
]
export const CORNERS = ['FL', 'FR', 'RL', 'RR']

export const clamp = (v: number, a: number, b: number): number =>
  v < a ? a : v > b ? b : v
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
/** Frame-rate independent approach: fraction of the remaining distance per second. */
export const approach = (
  cur: number,
  target: number,
  rate: number,
  dt: number,
): number => lerp(cur, target, 1 - Math.exp(-rate * dt))

/** Narrowing guard that keeps the original `isFinite` semantics for numbers. */
export const isFiniteNumber = (v: unknown): v is number =>
  typeof v === 'number' && isFinite(v)
