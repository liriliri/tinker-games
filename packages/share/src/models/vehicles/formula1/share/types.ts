import type { DetailLevel } from '../../../../lib/models/detail'
export {
  type DetailLevel,
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
} from '../../../../lib/models/detail'
import type { Ctx2D } from '../../../../lib/textures/canvas'

export type TeamStyle =
  'flash' | 'wave' | 'wedge' | 'split' | 'panel' | 'chevron'

// Colours are hex strings. Positions are fractions of the livery UV range.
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

export interface Driver {
  name: string
  code: string
  number: number
}

export type LiveryPainter = (
  ctx: Ctx2D,
  W: number,
  H: number,
  team: Team,
  driver: Driver | undefined,
  seat: number,
) => void

export interface Team {
  rearWingStyle?: 'factory' | 'classic' | 'special'
  sponsorIndex?: number
  id: string
  name: string
  short: string
  primary: string
  // Overrides the display colour for painted surfaces.
  basecoat?: string
  secondary: string
  accent: string
  metallic: number
  style: TeamStyle
  tone?: TeamTone
  // Replaces the default livery painter.
  paint?: LiveryPainter
  drivers: Driver[]
}

export interface CarEntry {
  team: Team
  driver: Driver
}

export interface GridEntry extends CarEntry {
  number: number
  index: number
  seat: number
}

export interface Formula1Options {
  team?: Team
  driver?: Driver
  seat?: number
  detail?: DetailLevel
}

// Car-local metres, with +X right, +Y up and -Z forward. Order sections by increasing Z.
export interface FormulaKit {
  id: string
  number: number
  airbox: [halfWidth: number, height: number, roundness: number]
  palette: Pick<Team, 'primary' | 'secondary' | 'accent' | 'style'>
  nose: [
    z: number,
    halfWidth: number,
    bottom: number,
    top: number,
    roundness: number,
  ][]
  pod: [
    z: number,
    inside: number,
    outside: number,
    bottom: number,
    top: number,
    waist: number,
    crown: number,
  ][]
  cover: [z: number, halfWidth: number, bottom: number, top: number][]
  fin: [z: number, height: number][]
  inlet: 'overbite' | 'shelf' | 'split' | 'vertical'
  wing: {
    // Each flap has its own spanwise profile. Heights are relative to the floor.
    elements: [
      zLE: number,
      chord: number,
      y: number,
      aoa: number,
      from: number,
      arch: number,
      tipRise: number,
      taper: number,
    ][]
    pylons: number[]
    painted: boolean
    span: number // centreline to the main endplate
    sweep: number
    bow: number
    outerRise: number
    // Longitudinal offset from the main plane tip and height, in metres.
    endplate: [number, number][]
  }
  rearWing: { rise: number; crown: [number, number][]; louvres: number }
}
