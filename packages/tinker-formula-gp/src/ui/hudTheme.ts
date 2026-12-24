import isFinite from 'licia/isFinite'
import isNum from 'licia/isNum'
import { lerp } from 'tinker-share/lib/math'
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
 * PANEL_R (3 px) softens corners the chamfer does not claim; PANEL_BLUR is
 * backdrop blur in design px. PANEL_DIM, not ink alpha, gives white numerals
 * contrast over a sunlit sky: transmission is `PANEL_DIM * (1 - bodyAlpha)`,
 * 0.62 x (1 - 0.63) = 23 %, so raising one means lowering the other.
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
  gaugeSize: 132,
  gaugeGap: 64,
  mini: 168,
}

/** Frame-rate independent approach: fraction of the remaining distance per second. */
export const approach = (
  cur: number,
  target: number,
  rate: number,
  dt: number,
): number => lerp(cur, target, 1 - Math.exp(-rate * dt))

/** Narrowing guard preserving numeric `isFinite` semantics. */
export const isFiniteNumber = (v: unknown): v is number =>
  isNum(v) && isFinite(v)
