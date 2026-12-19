import type { Ctx2D } from '../../../../../textures/share/canvas'
import { makeRng } from '../../../../../textures/share/noise'
import {
  BODY_V,
  FILL_SPONSORS,
  TITLE_SPONSORS,
  V_CARBON_HI,
  V_CARBON_LO,
} from './constants'
import { makePainter, type Painter } from './painter'
import { STYLES } from './styles'
import type { Driver, Team, TeamTone } from '../types'

function paintMarkings(
  p: Painter,
  team: Team,
  driver: Driver | undefined,
  seat: number,
): void {
  const A = team.accent
  const number = String(driver?.number ?? team.drivers[0].number)
  const light = pickReadable(team, ['#ffffff', '#f2f4f7'])
  const rng = makeRng(0)

  p.band(0, 1, V_CARBON_LO, V_CARBON_HI, '#111318')
  p.gradientV(0, 1, V_CARBON_LO - 0.055, V_CARBON_LO + 0.004, [
    [0, 'rgba(12,13,17,0)'],
    [1, 'rgba(12,13,17,0.92)'],
  ])
  p.gradientV(0, 1, V_CARBON_HI + 0.055, V_CARBON_HI - 0.004, [
    [0, 'rgba(12,13,17,0)'],
    [1, 'rgba(12,13,17,0.92)'],
  ])

  p.flankText(0.48, 0.235, number, {
    metres: 0.26,
    colour: light,
    weight: 900,
  })
  p.text(0.715, BODY_V.top, number, {
    face: 'top',
    metres: 0.26,
    colour: light,
    weight: 900,
  })

  p.flankText(0.47, 0.108, driver?.name ?? team.short, {
    metres: 0.056,
    colour: light,
    weight: 700,
    spacing: 0.1,
    maxMetres: 0.62,
  })
  p.flankText(0.628, 0.098, driver?.code ?? team.short, {
    metres: 0.072,
    colour: A,
    weight: 900,
    spacing: 0.06,
    italic: true,
    maxMetres: 0.3,
  })

  p.mirrorPoly(
    [
      [0.6, 0.212],
      [0.68, 0.206],
      [0.68, 0.226],
      [0.6, 0.232],
    ],
    seat === 0 ? '#111318' : '#f2c200',
  )

  p.flankText(0.8, 0.075, team.name.toUpperCase(), {
    metres: 0.048,
    colour: light,
    weight: 700,
    spacing: 0.1,
    maxMetres: 0.66,
  })

  const ti = team.sponsorIndex ?? 0
  const title = TITLE_SPONSORS[(ti * 3 + 1) % TITLE_SPONSORS.length]
  p.flankPatch(0.605, 0.196, 0.6, 0.155, title, { bg: light, fg: '#101216' })
  p.text(0.15, BODY_V.top, title, {
    face: 'top',
    metres: 0.075,
    colour: light,
    weight: 800,
    spacing: 0.06,
    maxMetres: 0.34,
  })

  const fills = [0, 1, 2, 3, 4].map(
    (i) =>
      FILL_SPONSORS[
        Math.floor(rng() * FILL_SPONSORS.length + i * 2.7) %
          FILL_SPONSORS.length
      ],
  )
  p.flankPatch(0.712, 0.196, 0.34, 0.09, fills[0], { bg: '#101216', fg: light })
  p.flankPatch(0.398, 0.176, 0.3, 0.085, fills[1], { bg: A, fg: '#101216' })
  p.text(0.885, BODY_V.top, fills[2], {
    face: 'top',
    metres: 0.055,
    colour: light,
    weight: 800,
    spacing: 0.05,
    maxMetres: 0.3,
  })
  p.flankText(0.29, 0.128, fills[3], {
    metres: 0.052,
    colour: light,
    weight: 800,
    spacing: 0.06,
    maxMetres: 0.36,
  })
  p.flankText(0.8, 0.15, fills[4], {
    metres: 0.045,
    colour: light,
    weight: 800,
    spacing: 0.06,
    maxMetres: 0.32,
  })

  p.flankText(0.245, 0.06, 'FORMULA GP WORLD CHAMPIONSHIP', {
    metres: 0.032,
    colour: 'rgba(255,255,255,0.55)',
    weight: 600,
    spacing: 0.05,
    maxMetres: 0.86,
  })

  p.ctx.save()
  p.ctx.globalAlpha = 0.2
  p.ctx.strokeStyle = '#05070a'
  p.ctx.lineWidth = Math.max(1.5, p.W * 0.0011)
  for (const u of PANEL_LINES) {
    p.ctx.beginPath()
    p.ctx.moveTo(p.X(u), 0)
    p.ctx.lineTo(p.X(u), p.H)
    p.ctx.stroke()
  }
  p.ctx.restore()
}

export const PANEL_LINES = [0.108, 0.253, 0.428, 0.56, 0.712, 0.868, 0.938]

function pickReadable(team: Team, options: readonly string[]): string {
  const lum = (hex: string): number => {
    const n = parseInt(hex.slice(1), 16)
    return (
      (0.2126 * ((n >> 16) & 255) +
        0.7152 * ((n >> 8) & 255) +
        0.0722 * (n & 255)) /
      255
    )
  }
  return lum(team.primary) > 0.62 ? '#12161c' : options[0]
}

export function paintDefault(
  ctx: Ctx2D,
  W: number,
  H: number,
  team: Team,
  driver: Driver | undefined,
  seat = 0,
): void {
  const p = makePainter(ctx, W, H)
  const style = STYLES[team.style] ?? STYLES.flash
  style(p, team)
  paintMarkings(p, team, driver, seat)
}

export function basecoatTeam(team: Team): Team {
  if (!team.basecoat) return team
  const t: Team = { ...team, primary: team.basecoat }
  if (team.tone) {
    const tone: TeamTone = { ...team.tone }
    for (const k of Object.keys(tone)) {
      if (tone[k] === team.primary) tone[k] = team.basecoat
    }
    t.tone = tone
  }
  return t
}
