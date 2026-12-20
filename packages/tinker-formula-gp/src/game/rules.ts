/** Weekend format, points, tyre compounds and the pure helpers race control shares. */
import { type TyreCompound } from 'tinker-share/models/vehicles/formula1'
import type {
  DifficultyDef,
  SessionDef,
  TyreSpec,
  WeekendFormat,
} from './types'

export const POINTS: number[] = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
export const FASTEST_LAP_POINT = 1

/** 80 km/h, the pit-lane limit. */
export const PIT_SPEED_LIMIT = 80 / 3.6
/** Safety-car delta pace and the VSC target, as a fraction of racing pace. */
export const SC_SPEED = 27.0 // m/s ≈ 97 km/h behind the safety car
export const SC_GAP = 22 // metres the field is bunched to
export const VSC_PACE = 0.62 // fraction of the AI's normal target speed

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
  inter: {
    labelKey: 'tyreInter',
    letter: 'IN',
    pace: 0.93,
    wear: 1.55,
    life: 0.62,
    colour: '#22e07c',
  },
  wet: {
    labelKey: 'tyreWet',
    letter: 'WE',
    pace: 0.86,
    wear: 1.35,
    life: 0.7,
    colour: '#3399ff',
  },
}
export const DRY_COMPOUNDS: TyreCompound[] = ['soft', 'medium', 'hard']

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

/** Session definitions. `minutes` is wall-clock length; qualifying knockouts eliminate `drop` cars from the back of the timesheet when the clock expires. */
export const SESSION_DEFS: Record<string, SessionDef> = {
  practice: {
    key: 'practice',
    labelKey: 'sessionFreePractice',
    short: 'FP',
    timed: true,
    minutes: 6,
    drop: 0,
    flyingStart: true,
  },
  q1: {
    key: 'q1',
    labelKey: 'sessionQualifying1',
    short: 'Q1',
    timed: true,
    minutes: 5,
    drop: 5,
    flyingStart: true,
  },
  q2: {
    key: 'q2',
    labelKey: 'sessionQualifying2',
    short: 'Q2',
    timed: true,
    minutes: 4,
    drop: 5,
    flyingStart: true,
  },
  q3: {
    key: 'q3',
    labelKey: 'sessionQualifying3',
    short: 'Q3',
    timed: true,
    minutes: 3.5,
    drop: 0,
    flyingStart: true,
  },
  race: {
    key: 'race',
    labelKey: 'sessionGrandPrix',
    short: 'RACE',
    timed: false,
    minutes: 0,
    drop: 0,
    flyingStart: false,
  },
  timeTrial: {
    key: 'timeTrial',
    labelKey: 'timeTrial',
    short: 'TT',
    timed: true,
    minutes: 10,
    drop: 0,
    flyingStart: true,
    solo: true,
  },
}

/** The camera modes the setup screen offers, with their message keys. */
export const CAMERA_OPTIONS = [
  { id: 'chase', labelKey: 'cameraChase' },
  { id: 'cockpit', labelKey: 'cameraCockpit' },
  { id: 'halo', labelKey: 'cameraHalo' },
  { id: 'bumper', labelKey: 'cameraBumper' },
  { id: 'tv', labelKey: 'cameraTv' },
  { id: 'hero', labelKey: 'cameraHero' },
  { id: 'wide', labelKey: 'cameraWide' },
]

export const WEEKEND_FORMATS: Record<string, WeekendFormat> = {
  quick: { labelKey: 'quickRace', sessions: ['race'] },
  grandPrix: {
    labelKey: 'raceWeekend',
    sessions: ['practice', 'q1', 'q2', 'q3', 'race'],
  },
  sprint: {
    labelKey: 'sprintWeekend',
    sessions: ['practice', 'q1', 'q2', 'q3', 'race'],
  },
  timeTrial: { labelKey: 'timeTrial', sessions: ['timeTrial'] },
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

export function formatClock(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds - m * 60)
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

/** A race distance, not a lap. `formatLapTime` has no hours field, so a full grand prix reads "63:12.480" instead of "1:03:12.480". */
export function formatRaceTime(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '--:--.---'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds - h * 3600) / 60)
  const s = seconds - h * 3600 - m * 60
  const mm = h > 0 && m < 10 ? `0${m}` : `${m}`
  return `${h > 0 ? `${h}:` : ''}${mm}:${s < 10 ? '0' : ''}${s.toFixed(3)}`
}
