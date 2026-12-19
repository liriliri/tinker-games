import { clamp, lerp } from '../../../../../lib/math'

// U runs from nose to tail. V wraps around the section from +X toward +Y.
const BODY_Z0 = -3.0
const BODY_Z1 = 2.45
export const BODY_LENGTH = BODY_Z1 - BODY_Z0
export const bodyU = (z: number): number => (z - BODY_Z0) / BODY_LENGTH

export const BODY_V = {
  right: 0.0,
  top: 0.25,
  left: 0.5,
  bottom: 0.75,
} as const

export const LIVERY_W = 2048
export const LIVERY_H = 1024

export const V_CARBON_LO = 0.62
export const V_CARBON_HI = 0.88

export const LIVERY_SS = 2

// Approximate circumference in metres at each U, used to size decals.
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
