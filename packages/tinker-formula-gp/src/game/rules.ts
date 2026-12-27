/** Session rules, points and the pure helpers race control shares. */
import isFinite from 'licia/isFinite'
import lpad from 'licia/lpad'
import type { DifficultyDef, SessionDef, SessionType } from './types'

export const POINTS: number[] = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
export const FASTEST_LAP_POINT = 1

export const RACE_LAPS = [3, 5, 10, 15, 24]
export const STARTING_GRID_OPTIONS: ReadonlyArray<readonly [number, string]> = [
  [0, 'autoGrid'],
  [1, 'pole'],
  [5, 'gridP5'],
  [10, 'gridP10'],
  [16, 'gridP16'],
  [20, 'gridLast'],
]
export const CAR_PALETTES = [
  null,
  ['#da303f', '#171b26', '#f8d16a'],
  ['#2864dc', '#e4edf8', '#54e5ee'],
  ['#18764f', '#101d1b', '#ecc170'],
  ['#f07c18', '#151820', '#58c9ff'],
  ['#e8c426', '#181a20', '#f4f6fa'],
  ['#7838c8', '#141522', '#ff80d5'],
  ['#c9d1dc', '#181d26', '#00d2be'],
  ['#1c1f26', '#0d0f13', '#ff414d'],
] as const

export const CAR_PALETTE_LABELS = [
  'paletteOriginal',
  'paletteRed',
  'paletteBlue',
  'paletteGreen',
  'paletteOrange',
  'paletteYellow',
  'palettePurple',
  'paletteSilver',
  'paletteBlack',
] as const

export const LIVERY_LABELS = ['liveryWorks', 'liveryHeritage', 'liverySpecial']

export const DIFFICULTIES: Record<string, DifficultyDef> = {
  rookie: {
    labelKey: 'difficultyRookie',
    ai: 0.76,
    fuel: 0.7,
    launchThrottle: 0.65,
  },
  amateur: {
    labelKey: 'difficultyAmateur',
    ai: 0.905,
    fuel: 0.85,
  },
  pro: {
    labelKey: 'difficultyPro',
    ai: 0.945,
    fuel: 1.0,
  },
  expert: {
    labelKey: 'difficultyExpert',
    ai: 0.975,
    fuel: 1.0,
  },
  legend: {
    labelKey: 'difficultyLegend',
    ai: 1.0,
    fuel: 1.0,
  },
  auto: {
    labelKey: 'difficultyAuto',
    ai: 0.96,
    fuel: 1.0,
  },
}

export const SESSION_DEFS: Record<SessionType, SessionDef> = {
  race: {
    labelKey: 'sessionGrandPrix',
    timed: false,
    minutes: 0,
  },
  timeTrial: {
    labelKey: 'timeTrial',
    timed: true,
    minutes: 10,
    solo: true,
  },
}

/** Marshal-flag atlas cells, as painted by `environment.js#flagTexture`. */
export const FLAG_CELL = { yellow: 0, blue: 1, chequered: 2, team: 3 }

/** How far past the white line all four wheels must be to count as off track. */
export const TRACK_LIMIT_MARGIN = 0.95
/** Seconds of sustained excursion before it becomes an official warning. */
export const TRACK_LIMIT_HOLD = 0.22

/** Per-car ring buffer of (progress, time) so a gap answers "how long ago was the car ahead where I am now?"; 2048 samples at 30 Hz is about one lap of history. */
export const TRACE_N = 2048
export const TRACE_DT = 1 / 30
/** A jump larger than this is a restage, not driving: rebaseline, don't integrate. */
export const TELEPORT_M = 45
/** Seconds behind the car ahead, at the detection point, that grants the flap. */
export const DRS_WINDOW = 1.0

/** Shortest signed distance from `a` to `b` around a loop of length `L`. */
export function wrapDelta(a: number, b: number, L: number) {
  let d = b - a
  if (d < -L * 0.5) d += L
  else if (d > L * 0.5) d -= L
  return d
}

/** Forward-only distance from `a` to `b` around a loop of length `L`. */
export function forwardDelta(a: number, b: number, L: number) {
  let d = b - a
  while (d < 0) d += L
  while (d >= L) d -= L
  return d
}

export function formatDelta(d: number): string {
  if (!isFinite(d)) return ''
  return `${d >= 0 ? '+' : '-'}${Math.abs(d).toFixed(3)}`
}

/** mm:ss.mmm — the canonical lap-time format. */
export function formatLapTime(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '--:--.---'
  const m = Math.floor(seconds / 60)
  const s = seconds - m * 60
  return `${m}:${lpad(s.toFixed(3), 6, '0')}`
}

/** The gap to the leader, in seconds. Zero reads as "leader". */
export function formatGap(seconds: number): string {
  if (!isFinite(seconds)) return '--'
  if (seconds === 0) return 'leader'
  return `+${seconds.toFixed(3)}`
}

/** Race distance (unlike a lap): adds an hours field so a full grand prix reads "1:03:12.480" instead of "63:12.480". */
export function formatRaceTime(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '--:--.---'
  const h = Math.floor(seconds / 3600)
  if (h <= 0) return formatLapTime(seconds)
  const m = Math.floor((seconds - h * 3600) / 60)
  const s = seconds - h * 3600 - m * 60
  return `${h}:${lpad(String(m), 2, '0')}:${lpad(s.toFixed(3), 6, '0')}`
}

// The grid and texture worker use one paint ID for the pattern and palette.
export function carPaintId(livery: number, palette: number): number {
  return livery + palette * LIVERY_LABELS.length
}
