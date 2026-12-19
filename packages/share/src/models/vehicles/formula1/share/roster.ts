import type { Team } from './types'

/**
 * The roster the painters read.
 *
 * A game owns its teams; the model only needs to know where a team sits in
 * the grid, because the title sponsor on the sidepod is picked by position.
 */
let roster: readonly Team[] = []

/**
 * Register the game's teams, in championship order. The order decides which
 * title sponsor each car carries, so it has to match the grid.
 */
export function setTeamRoster(teams: readonly Team[]): void {
  roster = teams
}

/**
 * Position of a team in the registered roster. Unknown teams fall back to
 * the first slot, which is what the painter did before a roster existed.
 */
export function teamIndex(team: Team): number {
  return Math.max(
    0,
    roster.findIndex((t) => t.id === team.id),
  )
}
