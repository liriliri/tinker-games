/**
 * The model contract for the formula car: the palette a livery is painted
 * from, the driver it belongs to, and the knobs the style painters read.
 *
 * A game owns its roster (teams, drivers, numbers) and hands the model a
 * palette; the model owns everything that turns a palette into paint.
 */
import type { Ctx2D } from '../../../../textures/share/canvas'

/** Base-painter selector: one of the style painters below. */
export type TeamStyle =
  'flash' | 'wave' | 'wedge' | 'split' | 'panel' | 'chevron'

/** Per-team knobs read by the style painters. Colour slots are hex strings; geometry slots are fractions of u / v. */
export interface TeamTone {
  nose?: string
  spine?: number
  pinstripe?: number
  tail?: string
  crest?: number
  wedge?: string
  split?: number
  invert?: boolean
  panel?: string
  chevron?: string
  [key: string]: string | number | boolean | undefined
}

/** One driver entry on a team. */
export interface Driver {
  name: string
  code: string
  number: number
}

/** A bespoke livery painter; `team.paint` overrides the default stack. */
export type LiveryPainter = (
  ctx: Ctx2D,
  W: number,
  H: number,
  team: Team,
  driver: Driver | undefined,
  seat: number,
) => void

/** One constructor entry in `TEAMS`. */
export interface Team {
  id: string
  name: string
  short: string
  /** Display colour (HUD, timing tower, hoardings) — NOT the painted base. */
  primary: string
  /** Paint reflectance for the base coat; see `basecoatTeam`. */
  basecoat?: string
  secondary: string
  accent: string
  metallic: number
  style: TeamStyle
  tone?: TeamTone
  paint?: LiveryPainter
  drivers: Driver[]
}

/** One car on the grid, in championship order. */
/** What the model needs to build one car: a palette and the driver in it. */
export interface CarEntry {
  team: Team
  driver: Driver
}

/** One car on the grid, in championship order. */
export interface GridEntry extends CarEntry {
  number: number
  index: number
  seat: number
}

/** Geometry budget: high is the player's car, low is the AI field. */
export type DetailLevel = 'high' | 'low'

/** What a consumer passes to build one car. */
export interface Formula1Options {
  /**
   * The palette the livery is painted from. Defaults to the showcase team.
   */
  team?: Team
  /** The driver whose number and helmet the car carries. */
  driver?: Driver
  /** Which seat of the team the driver sits in; selects the sponsor block. */
  seat?: number
  /** Geometry budget. Defaults to the showcase detail. */
  detail?: DetailLevel
}
