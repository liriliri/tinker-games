/**
 * Body UV space, the canvas size and the sponsor wordmarks.
 *
 * u runs nose (0) to rear crash structure (1); v runs circumferentially: 0.00 right flank, 0.25 top, 0.50 left flank, 0.75 floor.
 */

import { clamp, lerp } from '../../../../lib/math'

/** Local Z of the nose tip and the tail — the ends of the u axis. */
const BODY_Z0 = -3.0
const BODY_Z1 = 2.45
export const BODY_LENGTH = BODY_Z1 - BODY_Z0
export const bodyU = (z: number): number => (z - BODY_Z0) / BODY_LENGTH

/** v coordinates of the four cardinal points around a body section. */
export const BODY_V = {
  right: 0.0,
  top: 0.25,
  left: 0.5,
  bottom: 0.75,
} as const

/** Livery canvas size. */
export const LIVERY_W = 2048
export const LIVERY_H = 1024

/**
 * The paint wraps from the right flank over the top to the left flank; below
 * `V_CARBON_LO` (left) / above `V_CARBON_HI` (right) the surface is exposed
 * carbon. The two limits are mirror images about v = 0.25.
 */
export const V_CARBON_LO = 0.62
export const V_CARBON_HI = 0.88

/** 2x supersample for the livery bake — see `buildLiveryTexture`. */
export const LIVERY_SS = 2

/**
 * Perimeter of the visible body section at a given u, in metres. Sampled off
 * the chassis lofts (monocoque up to the sidepod inlet, then the sidepod, which
 * is the surface you actually see from trackside).
 */
const CIRC_TABLE: readonly (readonly [number, number])[] = [
  [0.0, 0.16],
  [0.08, 0.32],
  [0.16, 0.58],
  [0.25, 0.92],
  [0.33, 1.3],
  [0.44, 1.62],
  [0.52, 1.86],
  [0.62, 1.9],
  [0.72, 1.68],
  [0.8, 1.32],
  [0.88, 0.92],
  [0.94, 0.52],
  [1.0, 0.24],
]

export function circumferenceAt(u: number): number {
  const t = clamp(u, 0, 1)
  for (let i = 1; i < CIRC_TABLE.length; i++) {
    if (t <= CIRC_TABLE[i][0]) {
      const [u0, c0] = CIRC_TABLE[i - 1]
      const [u1, c1] = CIRC_TABLE[i]
      return lerp(c0, c1, (t - u0) / (u1 - u0))
    }
  }
  return CIRC_TABLE[CIRC_TABLE.length - 1][1]
}

// Fictional sponsor wordmarks. Two tiers: a title partner that gets the big
// sidepod block, and fillers for the small patches.
export const TITLE_SPONSORS = [
  'NITRON',
  'ORBIT DYNAMICS',
  'KAPPA',
  'HELIOS',
  'VANTA',
  'QUARTZ',
  'ZENITH',
  'ARGON',
  'MERIDIAN OIL',
  'CRUX',
]
export const FILL_SPONSORS = [
  'VOLT',
  'HYDRA',
  'AXION',
  'PRIME',
  'NOVA',
  'DELTA',
  'FLUX',
  'CIRRUS',
  'ONYX',
  'RIFT',
  'SABLE',
  'TERRA',
]
