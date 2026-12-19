/**
 * The base-coat styles a team can pick from.
 */

import type { Painter, Point2 } from './liveryPainter'
import type { Team, TeamStyle, TeamTone } from './types'

type StylePainter = (p: Painter, team: Team) => void

export const STYLES: Record<TeamStyle, StylePainter> = {
  /** Single strong colour, dark spine, thin accent pinstripe along the shoulder. */
  flash(p, team) {
    const { primary, secondary, accent } = team
    const tone: TeamTone = team.tone ?? {}
    p.band(0, 1, 0, 1, primary)
    p.band(0, 0.115, 0, 1, tone.nose ?? secondary)
    p.gradientBand(0.1, 0.2, 0, 1, [
      [0, tone.nose ?? secondary],
      [1, primary],
    ])
    // Dark engine-cover spine, tapering out over the airbox.
    p.mirrorPoly(
      [
        [0.55, 0.25],
        [0.63, 0.19],
        [0.86, 0.166],
        [1.0, 0.18],
        [1.0, 0.25],
      ],
      secondary,
    )
    // Accent pinstripe running the length of the shoulder line.
    const pin = tone.pinstripe ?? 0
    p.mirrorPoly(
      [
        [0.11, 0.176],
        [0.42, 0.128],
        [0.72, 0.12],
        [1.0, 0.15],
        [1.0, 0.15 + pin],
        [0.72, 0.12 + pin],
        [0.42, 0.128 + pin],
        [0.11, 0.176 + pin],
      ],
      accent,
    )
    p.mirrorPoly(
      [
        [0.0, 0.24],
        [0.09, 0.14],
        [0.09, 0.36],
        [0.0, 0.26],
      ],
      accent,
    )
  },

  /** Dark upper "cape" with a wavy lower boundary, accent crest line. */
  wave(p, team) {
    const { primary, secondary, accent } = team
    const tone: TeamTone = team.tone ?? {}
    p.band(0, 1, 0, 1, primary)
    p.band(0, 0.1, 0, 1, tone.nose ?? secondary)
    p.gradientBand(0.09, 0.19, 0, 1, [
      [0, tone.nose ?? secondary],
      [1, primary],
    ])
    const c = tone.crest ?? 0.32
    const cape: Point2[] = [
      [0.1, 0.25],
      [0.2, 0.196],
      [0.32, 0.15],
      [0.46, 0.128],
      [0.58, 0.152],
      [0.7, 0.118],
      [0.84, 0.15],
      [1.0, 0.182],
      [1.0, 0.25],
    ]
    p.mirrorPoly(cape, secondary)
    p.mirrorPoly(
      cape.map(([u, v], i): Point2 =>
        i < cape.length - 2 ? [u, v + 0.016] : [u, v],
      ),
      accent,
    )
    p.mirrorPoly(cape, secondary === accent ? primary : secondary)
    // Accent flick off the sidepod leading edge.
    p.mirrorPoly(
      [
        [0.42, 0.02],
        [0.56, 0.05],
        [0.62, 0.1],
        [0.56, 0.09],
        [0.42, 0.06],
      ],
      accent,
    )
    void c
  },

  /** Dark base with a big saturated wedge across the sidepod. */
  wedge(p, team) {
    const { primary, secondary, accent } = team
    const tone: TeamTone = team.tone ?? {}
    p.band(0, 1, 0, 1, primary)
    p.band(0, 1, 0.16, 0.34, secondary)
    p.band(0, 0.13, 0, 1, tone.nose ?? accent)
    p.gradientBand(0.12, 0.22, 0, 1, [
      [0, tone.nose ?? accent],
      [1, primary],
    ])
    p.mirrorPoly(
      [
        [0.3, 0.25],
        [0.52, 0.03],
        [0.74, 0.06],
        [0.8, 0.25],
      ],
      tone.wedge ?? primary,
    )
    p.mirrorPoly(
      [
        [0.44, 0.25],
        [0.56, 0.075],
        [0.62, 0.086],
        [0.56, 0.25],
      ],
      accent,
    )
    p.mirrorPoly(
      [
        [0.66, 0.25],
        [0.72, 0.098],
        [0.76, 0.104],
        [0.74, 0.25],
      ],
      accent,
    )
    p.mirrorPoly(
      [
        [0.86, 0.25],
        [0.9, 0.15],
        [1.0, 0.17],
        [1.0, 0.25],
      ],
      accent,
    )
  },

  /** Front/rear colour split on a swept diagonal. */
  split(p, team) {
    const { primary, secondary, accent } = team
    const tone: TeamTone = team.tone ?? {}
    const front = tone.invert ? secondary : primary
    const rear = tone.invert ? primary : secondary
    p.band(0, 1, 0, 1, front)
    const s = tone.split ?? 0.55
    p.mirrorPoly(
      [
        [s - 0.1, 0.25],
        [s + 0.02, 0.02],
        [1.0, 0.02],
        [1.0, 0.25],
      ],
      rear,
    )
    p.mirrorPoly(
      [
        [s - 0.115, 0.25],
        [s + 0.005, 0.02],
        [s + 0.03, 0.02],
        [s - 0.09, 0.25],
      ],
      accent,
    )
    p.band(0, 0.1, 0, 1, tone.nose ?? primary)
    p.gradientBand(0.09, 0.18, 0, 1, [
      [0, tone.nose ?? primary],
      [1, front],
    ])
    // Rear-wing-adjacent flash so the tail is not a dead slab.
    p.mirrorPoly(
      [
        [0.88, 0.25],
        [0.92, 0.15],
        [1.0, 0.17],
        [1.0, 0.25],
      ],
      accent,
    )
  },

  /** Dark base with a lighter structural panel over the sidepod and cover. */
  panel(p, team) {
    const { primary, secondary, accent } = team
    const tone: TeamTone = team.tone ?? {}
    p.band(0, 1, 0, 1, secondary)
    p.band(0, 1, 0.19, 0.31, primary)
    p.mirrorPoly(
      [
        [0.36, 0.25],
        [0.44, 0.055],
        [0.78, 0.07],
        [0.82, 0.25],
      ],
      tone.panel ?? primary,
    )
    p.band(0, 0.12, 0, 1, tone.nose ?? primary)
    p.gradientBand(0.11, 0.21, 0, 1, [
      [0, tone.nose ?? primary],
      [1, secondary],
    ])
    p.mirrorPoly(
      [
        [0.44, 0.055],
        [0.78, 0.07],
        [0.78, 0.088],
        [0.44, 0.073],
      ],
      accent,
    )
    p.mirrorPoly(
      [
        [0.12, 0.2],
        [0.36, 0.176],
        [0.36, 0.192],
        [0.12, 0.216],
      ],
      accent,
    )
  },

  /** Bold chevrons marching down the sidepod. */
  chevron(p, team) {
    const { primary, secondary, accent } = team
    const tone: TeamTone = team.tone ?? {}
    p.band(0, 1, 0, 1, primary)
    p.band(0, 0.12, 0, 1, tone.nose ?? secondary)
    p.gradientBand(0.11, 0.2, 0, 1, [
      [0, tone.nose ?? secondary],
      [1, primary],
    ])
    p.mirrorPoly(
      [
        [0.52, 0.25],
        [0.62, 0.02],
        [1.0, 0.02],
        [1.0, 0.25],
      ],
      secondary,
    )
    const ch = tone.chevron ?? accent
    for (let i = 0; i < 3; i++) {
      const u0 = 0.3 + i * 0.075
      p.mirrorPoly(
        [
          [u0, 0.25],
          [u0 + 0.1, 0.045],
          [u0 + 0.145, 0.045],
          [u0 + 0.045, 0.25],
        ],
        i === 1 ? accent : ch,
      )
    }
    p.mirrorPoly(
      [
        [0.7, 0.25],
        [0.76, 0.1],
        [0.8, 0.104],
        [0.76, 0.25],
      ],
      accent,
    )
  },
}
