/**
 * The markings every car carries, and the default painter.
 *
 * THE RIGHT FLANK IS ROTATED 180 deg, NOT MIRRORED: v is the ring angle measured UP from +X (so canvas Y runs the other way) and an observer on the right sees the nose on their right (so u runs right-to-left). Two flips = a 180 deg rotation, so face: right draws with scale(-1, -1).
 */

import type { Ctx2D } from '../../../../textures/share/canvas'
import { makeRng } from '../../../../textures/share/noise'
import {
  BODY_V,
  FILL_SPONSORS,
  TITLE_SPONSORS,
  V_CARBON_HI,
  V_CARBON_LO,
} from './liveryConstants'
import { makePainter, type Painter } from './liveryPainter'
import { STYLES } from './liveryStyles'
import { teamIndex } from './roster'
import type { Driver, Team, TeamTone } from './types'

function paintMarkings(
  p: Painter,
  team: Team,
  driver: Driver | undefined,
  seat: number,
): void {
  const A = team.accent
  const number = String(driver?.number ?? team.drivers[0].number)
  const light = pickReadable(team, ['#ffffff', '#f2f4f7'])
  // NOTE: the original JS calls `makeRng('livery/${team.id}')`. rng's
  // `seed >>> 0` coerces a non-numeric string to 0, so every team drew its
  // sponsor-fill sequence from the seed-0 stream. Passing 0 keeps the bake identical.
  const rng = makeRng(0)

  // Exposed carbon underside: the paint stops at the floor line. Painted here
  // rather than in the style painters so every team gets it.
  p.band(0, 1, V_CARBON_LO, V_CARBON_HI, '#111318')
  p.gradientV(0, 1, V_CARBON_LO - 0.055, V_CARBON_LO + 0.004, [
    [0, 'rgba(12,13,17,0)'],
    [1, 'rgba(12,13,17,0.92)'],
  ])
  p.gradientV(0, 1, V_CARBON_HI + 0.055, V_CARBON_HI - 0.004, [
    [0, 'rgba(12,13,17,0)'],
    [1, 'rgba(12,13,17,0.92)'],
  ])

  // Car number — sidepod flank (the big trackside read) and engine-cover top.
  //
  // LAYOUT IS LOAD BEARING HERE. A 260 mm numeral is 0.057 of u wide and 0.137
  // of v tall, so it collides with anything nearby: the flank number at
  // u = 0.505 sat under the title-sponsor patch at 0.573, and the top-deck
  // number at u = 0.775 crossed the constructor wordmark at 0.800. The number
  // moves forward on both faces and the sponsors move aft.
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

  // Driver identity. Surname above the sidepod inlet, code by the cockpit.
  // `maxMetres` everywhere the string is data: PEREZ-LIN and VERSTRAETE are
  // nearly twice the width of ZHAO at the same cap height.
  p.flankText(0.47, 0.108, driver?.name ?? team.short, {
    metres: 0.056,
    colour: light,
    weight: 700,
    spacing: 0.1,
    maxMetres: 0.62,
  })
  // The three-letter code sat at dv 0.126, which puts it at v = 0.376 —
  // exactly where the `flash` accent pinstripe runs and where the `wave` cape
  // edge crosses: accent-coloured text on an accent-coloured stripe, i.e.
  // invisible. dv 0.098 sits it just above the shoulder line.
  p.flankText(0.628, 0.098, driver?.code ?? team.short, {
    metres: 0.072,
    colour: A,
    weight: 900,
    spacing: 0.06,
    italic: true,
    maxMetres: 0.3,
  })

  // Seat marker: F1 distinguishes team-mates by the onboard-camera colour, so
  // mirror that with a coloured tab on the airbox shoulder.
  p.mirrorPoly(
    [
      [0.6, 0.212],
      [0.68, 0.206],
      [0.68, 0.226],
      [0.6, 0.232],
    ],
    seat === 0 ? '#111318' : '#f2c200',
  )

  // Constructor wordmark along the engine cover. Budget is short here — u = 0.80
  // is already inside the coke-bottle taper, so anything wider wraps around onto
  // a surface the camera cannot see and reads as truncated.
  p.flankText(0.8, 0.075, team.name.toUpperCase(), {
    metres: 0.048,
    colour: light,
    weight: 700,
    spacing: 0.1,
    maxMetres: 0.66,
  })

  // Sponsors. Title partner on the sidepod, fillers scattered on real estate a
  // photographer would actually see.
  // BY ID, NOT BY IDENTITY. `buildLiveryTexture` hands the painters a derived
  // team (see `basecoatTeam`), so an `indexOf` here returns -1 and every
  // sponsor patch paints the literal word "undefined".
  const ti = teamIndex(team)
  const title = TITLE_SPONSORS[(ti * 3 + 1) % TITLE_SPONSORS.length]
  p.flankPatch(0.605, 0.196, 0.6, 0.155, title, { bg: light, fg: '#101216' })
  // Nose top. `maxMetres` on a 'top' face is measured around the CIRCUMFERENCE,
  // and at u = 0.15 the whole section perimeter is only 0.55 m — 'ORBIT DYNAMICS'
  // at 75 mm cap wanted 0.69 m and wrapped back over both flanks.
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

  // Statutory-looking small print. 26 mm of cap height is 14 texels at 2048 —
  // below what a rasteriser can keep clean even supersampled — so it goes to
  // 32 mm and loses the letter spacing that was pushing it 1.1 m along a nose
  // section only 0.9 m of perimeter wide.
  p.flankText(0.245, 0.06, 'FORMULA GP WORLD CHAMPIONSHIP', {
    metres: 0.032,
    colour: 'rgba(255,255,255,0.55)',
    weight: 600,
    spacing: 0.05,
    maxMetres: 0.86,
  })

  // Painted panel breaks. Thin, low contrast — the normal map carries the
  // actual relief; this is just the shadow line in the paint.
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

/** The longitudinal panel joints, shared by the albedo and the normal bake. */
export const PANEL_LINES = [0.108, 0.253, 0.428, 0.56, 0.712, 0.868, 0.938]

/** Choose whichever of `options` contrasts best with the team's base coat. */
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

/** Default painter: base style, then the markings every car must carry. */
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

/**
 * Build (and cache) the livery albedo for a team/driver pair.
 * @returns {THREE.CanvasTexture} sRGB, flipY = false, ClampToEdge u / Repeat v.
 */
/**
 * THE BRAND COLOUR IS NOT A REFLECTANCE.
 *
 * `team.primary` is a display colour — right for the HUD and hoardings, wrong
 * for painting a car: #c8102e is 0.578 linear in red against 0.005 in green, so
 * red clips and green never leaves the bottom once a specular stacks on top,
 * and the highlight is then MATHEMATICALLY INVISIBLE. `basecoat` is the paint
 * reflectance: the same hue at ~0.36 of the linear red with green lifted 2.6x
 * off zero. Only the BASE COAT is trimmed.
 */
export function basecoatTeam(team: Team): Team {
  if (!team.basecoat) return team
  const t: Team = { ...team, primary: team.basecoat }
  if (team.tone) {
    const tone: TeamTone = { ...team.tone }
    // A `tone` slot that repeated the brand colour is base coat too (apex's
    // `tail`); one that names its own colour is a graphic and is left alone.
    for (const k of Object.keys(tone)) {
      if (tone[k] === team.primary) tone[k] = team.basecoat
    }
    t.tone = tone
  }
  return t
}
