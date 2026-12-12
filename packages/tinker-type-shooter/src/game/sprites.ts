import Phaser from 'phaser'
import { view } from '../lib/scale'

/** Generated sprite art, keyed by the texture key the game uses. */
export const SPRITE_IMAGES: Readonly<Record<string, string>> = {
  ship: 'ship.jpg',
  mine: 'mine.jpg',
  missile: 'missile.jpg',
  destroyer: 'destroyer.jpg',
  oppressor: 'oppressor.jpg',
  bullet: 'bullet.jpg',
  plasma: 'plasma.jpg',
  blast: 'blast.jpg',
  emp: 'emp.jpg',
  reticle: 'reticle.jpg',
  backdrop: 'backdrop.jpg',
}

/**
 * Scale that draws a texture so its longest side spans `size` design pixels.
 * Generated art arrives at whatever resolution the model chose, so every
 * sprite measures its own texture instead of assuming a fixed pixel ratio.
 */
export function drawScale(
  texture: Phaser.Textures.Texture,
  size: number,
): number {
  const source = texture.source[0]
  return (size * view.unit) / Math.max(source.width, source.height)
}

/** Scale that makes a texture cover the whole view, cropping the overflow. */
export function coverScale(texture: Phaser.Textures.Texture): number {
  const source = texture.source[0]
  return Math.max(view.width / source.width, view.height / source.height)
}
