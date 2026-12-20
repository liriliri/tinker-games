/** The championship roster: ten teams, twenty drivers, and the grid order. Names, colours and numbers are this game's; the car model itself lives in the tinker-share formula1 family and takes a palette from here. */
import {
  w17,
  sf26,
  mcl40,
  rb22,
  type GridEntry as BaseGridEntry,
  type Team,
} from 'tinker-share/models/vehicles/formula1'

type RaceTeam = Team & { model: typeof w17 }
export type GridEntry = BaseGridEntry & { team: RaceTeam }

const roster: RaceTeam[] = [
  {
    id: 'apex',
    model: sf26,
    name: 'Apex Grand Prix',
    short: 'APX',
    primary: '#c8102e',
    basecoat: '#7e1f27',
    secondary: '#0e1014',
    accent: '#ffd400',
    metallic: 0.3,
    style: 'flash',
    tone: { nose: '#0e1014', spine: 0.95, pinstripe: 0.02, tail: '#c8102e' },
    drivers: [
      { name: 'RENZO', code: 'REN', number: 16 },
      { name: 'VOSS', code: 'VOS', number: 55 },
    ],
  },
  {
    id: 'meridian',
    model: w17,
    name: 'Meridian Works',
    short: 'MER',
    primary: '#00b3a4',
    secondary: '#101418',
    accent: '#d8ff3a',
    metallic: 0.42,
    style: 'wave',
    tone: { nose: '#101418', crest: 0.34, tail: '#101418' },
    drivers: [
      { name: 'HALVORSEN', code: 'HAL', number: 44 },
      { name: 'OKORO', code: 'OKO', number: 63 },
    ],
  },
  {
    id: 'oryx',
    model: rb22,
    name: 'Oryx Motorsport',
    short: 'ORX',
    primary: '#0a1f52',
    secondary: '#0a0d14',
    accent: '#e8232a',
    metallic: 0.26,
    style: 'wedge',
    tone: { nose: '#e8232a', wedge: '#132f77', tail: '#0a1f52' },
    drivers: [
      { name: 'VERSTRAETE', code: 'VER', number: 1 },
      { name: 'PEREZ-LIN', code: 'PLN', number: 11 },
    ],
  },
  {
    id: 'sierra',
    model: mcl40,
    name: 'Sierra Corse',
    short: 'SIE',
    primary: '#f45c0a',
    secondary: '#15181d',
    accent: '#f2f4f7',
    metallic: 0.24,
    style: 'split',
    tone: { nose: '#f45c0a', split: 0.63, tail: '#15181d' },
    drivers: [
      { name: 'NORVILLE', code: 'NOR', number: 4 },
      { name: 'PIASTRE', code: 'PIA', number: 81 },
    ],
  },
  {
    id: 'astra',
    model: w17,
    name: 'Astra Racing',
    short: 'AST',
    primary: '#00544a',
    secondary: '#0b1412',
    accent: '#c6ff2e',
    metallic: 0.36,
    style: 'panel',
    tone: { nose: '#0b1412', panel: '#00544a', tail: '#00544a' },
    drivers: [
      { name: 'ALONZO', code: 'ALO', number: 14 },
      { name: 'STROUD', code: 'STR', number: 18 },
    ],
  },
  {
    id: 'volta',
    model: rb22,
    name: 'Volta Squadra',
    short: 'VLT',
    primary: '#1141c8',
    secondary: '#0a0f1c',
    accent: '#f2c200',
    metallic: 0.3,
    style: 'chevron',
    tone: { nose: '#0a0f1c', chevron: '#ff2e88', tail: '#1141c8' },
    drivers: [
      { name: 'GASTON', code: 'GAS', number: 10 },
      { name: 'TSUKI', code: 'TSU', number: 22 },
    ],
  },
  {
    id: 'nimbus',
    model: sf26,
    name: 'Nimbus F1',
    short: 'NIM',
    primary: '#e3e7ec',
    secondary: '#12233f',
    accent: '#0aa3ff',
    metallic: 0.34,
    style: 'split',
    tone: { nose: '#12233f', split: 0.4, invert: true, tail: '#12233f' },
    drivers: [
      { name: 'ALBIN', code: 'ALB', number: 23 },
      { name: 'SARGENT', code: 'SAR', number: 2 },
    ],
  },
  {
    id: 'kestrel',
    model: mcl40,
    name: 'Kestrel Racing',
    short: 'KES',
    primary: '#a3186f',
    secondary: '#12080f',
    accent: '#ff8fd0',
    metallic: 0.32,
    style: 'chevron',
    tone: { nose: '#12080f', chevron: '#ff8fd0', tail: '#a3186f' },
    drivers: [
      { name: 'BOTTOMLEY', code: 'BOT', number: 77 },
      { name: 'ZHAO', code: 'ZHA', number: 24 },
    ],
  },
  {
    id: 'halcyon',
    model: w17,
    name: 'Halcyon Motors',
    short: 'HAL',
    primary: '#30343c',
    secondary: '#0b0d10',
    accent: '#ff5c00',
    metallic: 0.55,
    style: 'panel',
    tone: { nose: '#ff5c00', panel: '#4a5058', tail: '#30343c' },
    drivers: [
      { name: 'MAGNUS', code: 'MAG', number: 20 },
      { name: 'HULKE', code: 'HUL', number: 27 },
    ],
  },
  {
    id: 'zephyr',
    model: rb22,
    name: 'Zephyr GP',
    short: 'ZEP',
    primary: '#4fb2ee',
    secondary: '#0c1116',
    accent: '#122f6b',
    metallic: 0.38,
    style: 'wave',
    tone: { nose: '#f2f4f7', crest: 0.3, tail: '#122f6b' },
    drivers: [
      { name: 'RICCI', code: 'RIC', number: 3 },
      { name: 'DEVRIES', code: 'DEV', number: 21 },
    ],
  },
]

export const TEAMS: RaceTeam[] = roster.map((team, sponsorIndex) => ({
  ...team,
  sponsorIndex,
}))

/** All 20 entries in championship order: { team, driver, number, index, seat }. */
export function fullGrid(): GridEntry[] {
  const out: GridEntry[] = []
  TEAMS.forEach((team, ti) => {
    team.drivers.forEach((driver, di) => {
      out.push({
        team,
        driver,
        number: driver.number,
        index: ti * 2 + di,
        seat: di,
      })
    })
  })
  return out
}

/** The player is handed a seat rather than picking one. The CHASSIS is drawn FIRST, so all four cars come up equally often: drawing uniformly over the twenty entries would hand the two chassis that run three teams a 30% share of the draw instead of 25%. */
export function randomEntryIndex(random: () => number = Math.random): number {
  const chassis = [...new Set(TEAMS.map((team) => team.model))]
  const model = chassis[Math.floor(random() * chassis.length)]
  const runners = TEAMS.filter((team) => team.model === model)
  const team = runners[Math.floor(random() * runners.length)]
  const driver = team.drivers[Math.floor(random() * team.drivers.length)]
  return fullGrid().findIndex(
    (entry) => entry.team === team && entry.driver === driver,
  )
}

/** Alternate paint is scoped to the player model. Timing and team identity stay unchanged. */
export function withLivery(entry: GridEntry, choice: number): GridEntry {
  if (!choice) return entry
  const team = entry.team
  const palette =
    choice === 1
      ? {
          primary: '#f5ecd4',
          secondary: team.primary,
          accent: '#bf913b',
          style: 'split' as const,
        }
      : {
          primary: '#19192d',
          secondary: team.primary,
          accent: '#69ffdf',
          style: 'wave' as const,
        }
  return {
    ...entry,
    team: {
      ...team,
      ...palette,
      id: team.id + '-kit-' + choice,
      basecoat: palette.primary,
      tone: { nose: team.primary, tail: team.primary },
    },
  }
}
