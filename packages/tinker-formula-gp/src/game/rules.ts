/** Session rules, points, tyre compounds and the pure helpers race control shares. */
import isFinite from 'licia/isFinite'
import lpad from 'licia/lpad'
import { type TyreCompound } from 'tinker-share/models/vehicles/formula1'
import type { DifficultyDef, SessionDef, TyreSpec, SessionType } from './types'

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
export const LIVERY_LABELS = ['liveryWorks', 'liveryHeritage', 'liverySpecial']

/** 80 km/h, the pit-lane limit. */
export const PIT_SPEED_LIMIT = 80 / 3.6

/** Tyre compounds as race control sees them: relative pace, a wear multiplier on the physics `tyreWearRate`, and how far they will go. */
export const TYRES: Record<TyreCompound, TyreSpec> = {
  soft: {
    labelKey: 'tyreSoft',
    letter: 'C5',
    pace: 1.014,
    wear: 1.85,
    life: 0.55,
    colour: '#ff2d37',
  },
  medium: {
    labelKey: 'tyreMedium',
    letter: 'C3',
    pace: 1.0,
    wear: 1.2,
    life: 0.78,
    colour: '#ffd21e',
  },
  hard: {
    labelKey: 'tyreHard',
    letter: 'C1',
    pace: 0.985,
    wear: 0.85,
    life: 1.0,
    colour: '#eef2f6',
  },
}

export const DIFFICULTIES: Record<string, DifficultyDef> = {
  rookie: {
    labelKey: 'difficultyRookie',
    ai: 0.86,
    assists: { tc: 1.0, abs: 1.0, stability: 1.0 },
    fuel: 0.7,
    wear: 0.55,
  },
  amateur: {
    labelKey: 'difficultyAmateur',
    ai: 0.905,
    assists: { tc: 0.7, abs: 0.8, stability: 0.6 },
    fuel: 0.85,
    wear: 0.75,
  },
  pro: {
    labelKey: 'difficultyPro',
    ai: 0.945,
    assists: { tc: 0.35, abs: 0.5, stability: 0.3 },
    fuel: 1.0,
    wear: 1.0,
  },
  expert: {
    labelKey: 'difficultyExpert',
    ai: 0.975,
    assists: { tc: 0.1, abs: 0.2, stability: 0.1 },
    fuel: 1.0,
    wear: 1.15,
  },
  legend: {
    labelKey: 'difficultyLegend',
    ai: 1.0,
    assists: { tc: 0, abs: 0, stability: 0 },
    fuel: 1.0,
    wear: 1.3,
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
/** Sustained excursion that becomes an official warning. */
export const TRACK_LIMIT_HOLD = 0.22

/** Every car keeps a ring buffer of (progress, time) so a gap is answered the way a real timing loop answers it — "how long ago was the car ahead standing where I am now?" 2048 samples at 30 Hz is about one lap of history, exactly as far back as a gap is meaningful. */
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

/** A race distance, not a lap. `formatLapTime` has no hours field, so a full grand prix reads "63:12.480" instead of "1:03:12.480". */
export function formatRaceTime(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '--:--.---'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds - h * 3600) / 60)
  const s = seconds - h * 3600 - m * 60
  const mm = h > 0 ? lpad(String(m), 2, '0') : `${m}`
  return `${h > 0 ? `${h}:` : ''}${mm}:${lpad(s.toFixed(3), 6, '0')}`
}
