import type { TankLevel } from './types'

export interface TankPalette {
  body: number
  light: number
  dark: number
}

/**
 * Muted field paints — still map to Battle City roles (P1 sand, P2 olive,
 * bots grey / slate / rust / maroon) but read as real armour, not arcade neon.
 */
export const TANK_PALETTES: Record<
  'player' | 'player2' | TankLevel,
  TankPalette
> = {
  // Desert sand / warm drab (was bright yellow).
  player: { body: 0xb89a56, light: 0xd2c08a, dark: 0x5a4828 },
  // NATO olive drab (was bright green).
  player2: { body: 0x4e5c3a, light: 0x7a8a5c, dark: 0x2a3420 },
  // Weathered armour grey-green (was chrome silver).
  basic: { body: 0x7a7e72, light: 0xa4a89c, dark: 0x3a3e38 },
  // Cold blue-grey (was toy cyan).
  fast: { body: 0x5a6e78, light: 0x8a9ea8, dark: 0x2a3840 },
  // Burnt sienna / rust drab (was neon orange).
  power: { body: 0x8a5a34, light: 0xb88858, dark: 0x3e2814 },
  // Dark maroon drab (was arcade red/purple).
  armor: { body: 0x6e3c34, light: 0x9a6a58, dark: 0x2e1a18 },
}
