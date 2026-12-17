import {
  m48a5,
  m46,
  m1a1,
  challenger2,
  type TankPalette,
} from 'tinker-share/models/vehicles/tank'

export const TANKS = {
  basic: m48a5,
  fast: m46,
  power: m1a1,
  armor: challenger2,
}
export type TankLevel = keyof typeof TANKS
export const TANK_LEVELS = Object.keys(TANKS) as TankLevel[]
const HULL_LENGTH = 0.76
export const TRACK_HALF_WIDTH_REF = m46.trackHalfWidth(HULL_LENGTH)
export const PLAYER_PAINT = {
  player: { body: 0xb89a56, light: 0xd2c08a, dark: 0x5a4828 },
  player2: { body: 0x4e5c3a, light: 0x7a8a5c, dark: 0x2a3420 },
}

export function spawnTank(level: TankLevel, palette?: TankPalette) {
  const model = TANKS[level]
  return {
    ...model.create({ hullLength: HULL_LENGTH, palette }),
    trackHalfWidth: model.trackHalfWidth(HULL_LENGTH),
  }
}
