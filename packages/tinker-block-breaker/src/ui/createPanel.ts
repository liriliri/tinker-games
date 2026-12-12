import Phaser from 'phaser'
import { COLORS } from './constants'
import { s } from '../lib/scale'

interface PanelOptions {
  fill?: number
  border?: number
  radius?: number
  alpha?: number
}

/**
 * Dialog frame: a soft shadow, a glow in the border colour, a dark body and
 * a double rim. The second, fainter rim is what makes it read as a frame
 * from a game rather than as a card from a web page.
 */
function drawPanel(
  gfx: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  options: PanelOptions = {},
): void {
  const radius = s(options.radius ?? 18)
  const border = options.border ?? COLORS.panelLight
  const fill = options.fill ?? COLORS.panel
  const left = s(x)
  const top = s(y)
  const w = s(width)
  const h = s(height)

  gfx.fillStyle(COLORS.shadow, 0.5)
  gfx.fillRoundedRect(left, top + s(8), w, h, radius)

  gfx.fillStyle(border, 0.2)
  gfx.fillRoundedRect(
    left - s(4),
    top - s(4),
    w + s(8),
    h + s(8),
    radius + s(4),
  )

  gfx.fillStyle(fill, options.alpha ?? 0.94)
  gfx.fillRoundedRect(left, top, w, h, radius)

  gfx.fillStyle(0xffffff, 0.025)
  gfx.fillRoundedRect(left + s(3), top + s(3), w - s(6), h * 0.4, radius)

  gfx.lineStyle(Math.max(2, s(2.5)), border, 1)
  gfx.strokeRoundedRect(left, top, w, h, radius)

  gfx.lineStyle(Math.max(1, s(1)), border, 0.35)
  gfx.strokeRoundedRect(
    left + s(7),
    top + s(7),
    w - s(14),
    h - s(14),
    Math.max(1, radius - s(6)),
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
