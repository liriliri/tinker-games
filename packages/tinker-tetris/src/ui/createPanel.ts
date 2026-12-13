import Phaser from 'phaser'
import { fillSmoothRoundedRect } from '../lib/util'
import { COLORS } from './constants'
import { s } from '../lib/scale'

interface PanelOptions {
  fill?: number
  border?: number
  radius?: number
}

const OUTLINE = 2
const BORDER = 3
const SHADOW_OFFSET = 5

/**
 * Sticker-style panel: drop shadow, dark rim, coloured border and a gloss
 * band on top. Border and fill are separate so a panel can take a player
 * colour without changing the rest of the look.
 */
export function drawPanel(
  gfx: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  options: PanelOptions = {},
): void {
  const radius = s(options.radius ?? 12)
  const border = options.border ?? COLORS.panelLight
  const fill = options.fill ?? COLORS.panel
  const outline = s(OUTLINE)
  const inset = s(BORDER)
  const innerWidth = s(width) - inset * 2
  const innerHeight = s(height) - inset * 2
  // A square panel stays square all the way down; only rounded ones inset.
  const rounded = radius > 0
  const innerRadius = rounded ? Math.max(1, radius - inset) : 0
  const outerRadius = rounded ? radius + outline : 0

  fillSmoothRoundedRect(
    gfx,
    s(x) - outline,
    s(y + SHADOW_OFFSET) - outline,
    s(width) + outline * 2,
    s(height) + outline * 2,
    outerRadius,
    COLORS.shadow,
    0.35,
  )
  fillSmoothRoundedRect(
    gfx,
    s(x) - outline,
    s(y) - outline,
    s(width) + outline * 2,
    s(height) + outline * 2,
    outerRadius,
    COLORS.outline,
  )
  fillSmoothRoundedRect(gfx, s(x), s(y), s(width), s(height), radius, border)
  fillSmoothRoundedRect(
    gfx,
    s(x) + inset,
    s(y) + inset,
    innerWidth,
    innerHeight,
    innerRadius,
    fill,
  )
  fillSmoothRoundedRect(
    gfx,
    s(x) + inset + s(2),
    s(y) + inset + s(2),
    innerWidth - s(4),
    Math.min(innerHeight * 0.42, s(40)),
    innerRadius,
    0xffffff,
    0.12,
  )
}

export function createPanel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  options: PanelOptions = {},
): Phaser.GameObjects.Graphics {
  const gfx = scene.add.graphics()
  drawPanel(gfx, x, y, width, height, options)
  return gfx
}
