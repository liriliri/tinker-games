import Phaser from 'phaser'
import { TILE_BORDER_RADIUS } from '../lib/layout'
import { s } from '../lib/scale'
import { fillSmoothRoundedRect, strokeSmoothRoundedRect } from '../lib/util'
import { getTileStyle } from './constants'
import { sharpTextStyle } from './sharpText'

export interface TileVisualOptions {
  size: number
  fontSize?: number
  alpha?: number
  depth?: number
  glow?: boolean
  textOffsetY?: number
}

/** Builds a tile drawn around the given center point. */
export function createTileVisual(
  scene: Phaser.Scene,
  value: number,
  x: number,
  y: number,
  options: TileVisualOptions,
): Phaser.GameObjects.Container {
  const style = getTileStyle(value)
  const size = options.size
  const half = size / 2

  const container = scene.add.container(x, y)
  if (options.depth !== undefined) container.setDepth(options.depth)
  if (options.alpha !== undefined) container.setAlpha(options.alpha)

  const bg = scene.add.graphics()
  fillSmoothRoundedRect(
    bg,
    -half,
    -half,
    size,
    size,
    s(TILE_BORDER_RADIUS),
    style.bg,
  )

  if (options.glow && style.glow) {
    strokeSmoothRoundedRect(
      bg,
      -half,
      -half,
      size,
      size,
      s(TILE_BORDER_RADIUS),
      0xffffff,
      style.glow / 3,
    )
  }

  const text = scene.add
    .text(
      0,
      options.textOffsetY ?? 0,
      String(value),
      sharpTextStyle(options.fontSize ?? style.fontSize, {
        color: style.text,
        fontStyle: 'bold',
      }),
    )
    .setOrigin(0.5)

  container.add([bg, text])
  return container
}
