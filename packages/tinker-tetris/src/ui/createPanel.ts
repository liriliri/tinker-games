import Phaser from 'phaser'
import { fillSmoothRoundedRect, strokeSmoothRoundedRect } from '../lib/util'
import { COLORS } from './constants'
import { s } from '../lib/scale'

interface PanelOptions {
  fill?: number
  border?: number
  radius?: number
  alpha?: number
  borderAlpha?: number
}

export function drawPanel(
  gfx: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  options: PanelOptions = {},
): void {
  const radius = s(options.radius ?? 10)
  fillSmoothRoundedRect(
    gfx,
    s(x),
    s(y),
    s(width),
    s(height),
    radius,
    options.fill ?? COLORS.panel,
  )
  strokeSmoothRoundedRect(
    gfx,
    s(x),
    s(y),
    s(width),
    s(height),
    radius,
    options.border ?? COLORS.panelLight,
    options.borderAlpha ?? 1,
    s(1.5),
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
