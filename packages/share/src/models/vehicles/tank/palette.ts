import type { TankKind } from './types'

export interface TankPalette {
  body: number
  light: number
  dark: number
}

export const TANK_PALETTES: Record<TankKind, TankPalette> = {
  // Weathered armour grey-green (was chrome silver).
  m48a5: { body: 0x7a7e72, light: 0xa4a89c, dark: 0x3a3e38 },
  // Cold blue-grey (was toy cyan).
  m46: { body: 0x5a6e78, light: 0x8a9ea8, dark: 0x2a3840 },
  // Burnt sienna / rust drab (was neon orange).
  m1a1: { body: 0x8a5a34, light: 0xb88858, dark: 0x3e2814 },
  // Dark maroon drab (was arcade red/purple).
  challenger2: { body: 0x6e3c34, light: 0x9a6a58, dark: 0x2e1a18 },
}
