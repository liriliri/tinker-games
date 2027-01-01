import { CAR_PALETTES, LIVERY_LABELS } from '../rules'
import { TEAMS } from 'tinker-share/scenes/track/teams'
import type { GridEntry as BaseGridEntry } from 'tinker-share/models/vehicles/formula1'

export type GridEntry = BaseGridEntry & { team: (typeof TEAMS)[number] }

/** One chassis of the grid and the first grid index that drives it. */
export type ModelEntry = { model: GridEntry['team']['model']; driver: number }

const gridIndex = (teamIndex: number, driverIndex: number): number =>
  teamIndex * 2 + driverIndex

export function fullGrid(): GridEntry[] {
  const out: GridEntry[] = []
  TEAMS.forEach((team, ti) => {
    team.drivers.forEach((driver, di) => {
      out.push({
        team,
        driver,
        number: driver.number,
        index: gridIndex(ti, di),
        seat: di,
      })
    })
  })
  return out
}

/** The distinct chassis on the grid, in first-appearance order. */
export function modelEntries(grid: GridEntry[]): ModelEntry[] {
  const models = [...new Set(grid.map(({ team }) => team.model))]
  return models.map((model) => ({
    model,
    driver: grid.findIndex(({ team }) => team.model === model),
  }))
}

/** Draw the CHASSIS first so all four models come up equally often (25% each); drawing uniformly over the twenty entries would give the two three-team chassis a 30% share. */
export function randomEntryIndex(random: () => number = Math.random): number {
  const chassis = [...new Set(TEAMS.map((team) => team.model))]
  const model = chassis[Math.floor(random() * chassis.length)]
  const runners = TEAMS.filter((team) => team.model === model)
  const team = runners[Math.floor(random() * runners.length)]
  const driver = team.drivers[Math.floor(random() * team.drivers.length)]
  return gridIndex(TEAMS.indexOf(team), team.drivers.indexOf(driver))
}

/** Alternate paint is scoped to the player model. Timing and team identity stay unchanged. */
export function withLivery(entry: GridEntry, paintId: number): GridEntry {
  if (!paintId) return entry
  const choice = paintId % LIVERY_LABELS.length
  const custom = CAR_PALETTES[Math.floor(paintId / LIVERY_LABELS.length)]
  const team = entry.team
  const livery =
    choice === 0
      ? team
      : choice === 1
        ? {
            primary: '#f5ecd4',
            secondary: team.primary,
            accent: '#bf913b',
            style: 'panel' as const,
          }
        : {
            primary: '#19192d',
            secondary: team.primary,
            accent: '#69ffdf',
            style: 'chevron' as const,
          }
  const [primary, secondary, accent] = custom ?? [
    livery.primary,
    livery.secondary,
    livery.accent,
  ]
  return {
    ...entry,
    team: {
      ...team,
      primary,
      secondary,
      accent,
      style: livery.style,
      rearWingStyle:
        choice === 0 ? 'factory' : choice === 1 ? 'classic' : 'special',
      id: team.id + '-kit-' + paintId,
      basecoat: primary,
      tone: custom
        ? { nose: secondary, tail: secondary }
        : { nose: team.primary, tail: team.primary },
    },
  }
}
