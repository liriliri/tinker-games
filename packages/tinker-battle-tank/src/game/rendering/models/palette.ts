import sum from 'licia/sum'
import type { TankPalette } from 'tinker-share/models/vehicles/tank'
import type { TankLevel } from '../../tanks'
import { PLAYER_PAINT, TANKS } from './tanks'
/** Flash schemes reuse the same muted paints so HP colour cycles stay readable. */
type SchemeName = 'silver' | 'green' | 'yellow'

const SCHEME_PALETTES: Record<SchemeName, TankPalette> = {
  silver: TANKS.basic.palette,
  green: PLAYER_PAINT.player2,
  yellow: PLAYER_PAINT.player,
}

/**
 * Armour HP flash pairs, indexed by remaining HP. The primary colour holds
 * for 3 of every 6 frames so a hit reads as a blink, not a hard 50/50 flicker.
 */
const ARMOR_HP_SCHEMES: Partial<Record<number, [SchemeName, SchemeName]>> = {
  4: ['silver', 'green'],
  3: ['silver', 'yellow'],
  2: ['green', 'yellow'],
}

/** Frame weights of one 6-frame flash cycle. */
const ARMOR_FLASH_CYCLE = [3, 1, 1, 1]

/** Hot power-up flash — brighter than armour maroon so the red pulse reads. */
const POWER_UP_RED: TankPalette = {
  body: 0xe22424,
  light: 0xff7a5c,
  dark: 0x6e0c0c,
}

const POWER_UP_SILVER: TankPalette = {
  body: 0x9aa0a6,
  light: 0xd0d4d8,
  dark: 0x4a5056,
}

/** Half-period of the power-up red/silver pulse, in ms (8 frames @ 60fps). */
const POWER_UP_FLASH_HALF_MS = (1000 / 60) * 8

/** 0 = silver, 1 = full red — smooth sine, not a hard blink. */
export function powerUpFlashAmount(clockMs: number) {
  return 0.5 + 0.5 * Math.sin((clockMs * Math.PI) / POWER_UP_FLASH_HALF_MS)
}

/**
 * Resolves the bot palette for the current frame, matching the reference
 * withPowerUp red/silver pulse and armor HP colour cycles.
 */
export function resolveBotPalette(
  level: TankLevel,
  hp: number,
  withPowerUp: boolean,
  clockMs: number,
): TankPalette {
  const frameMs = 1000 / 60
  if (withPowerUp) {
    return lerpPalette(
      POWER_UP_SILVER,
      POWER_UP_RED,
      powerUpFlashAmount(clockMs),
    )
  }
  if (level !== 'armor') {
    return TANKS[level].palette
  }
  const scheme = hp >= 4 ? ARMOR_HP_SCHEMES[4] : ARMOR_HP_SCHEMES[hp]
  if (scheme) {
    const [primary, secondary] = scheme
    const colors: SchemeName[] = [primary, secondary, primary, secondary]
    return SCHEME_PALETTES[
      pickTimedColor(clockMs, frameMs, ARMOR_FLASH_CYCLE, colors)
    ]
  }
  return SCHEME_PALETTES.silver
}

function lerpChannel(a: number, b: number, t: number) {
  return Math.round(a + (b - a) * t)
}

function lerpHex(a: number, b: number, t: number) {
  const ar = (a >> 16) & 255
  const ag = (a >> 8) & 255
  const ab = a & 255
  const br = (b >> 16) & 255
  const bg = (b >> 8) & 255
  const bb = b & 255
  return (
    (lerpChannel(ar, br, t) << 16) |
    (lerpChannel(ag, bg, t) << 8) |
    lerpChannel(ab, bb, t)
  )
}

function lerpPalette(a: TankPalette, b: TankPalette, t: number): TankPalette {
  return {
    body: lerpHex(a.body, b.body, t),
    light: lerpHex(a.light, b.light, t),
    dark: lerpHex(a.dark, b.dark, t),
  }
}

function pickTimedColor<T extends string>(
  clockMs: number,
  frameMs: number,
  durations: number[],
  colors: T[],
): T {
  const total = sum(...durations)
  let frame = Math.floor(clockMs / frameMs) % total
  let index = 0
  while (frame >= durations[index]) {
    frame -= durations[index]
    index += 1
  }
  return colors[index]
}
