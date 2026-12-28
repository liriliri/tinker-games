import Phaser from 'phaser'
import { getFontFamily } from 'tinker-share/lib/i18n'
import { px } from '../../lib/scale'

/** Creates a text object whose font size is given in design pixels. */
export function makeText(
  scene: Phaser.Scene,
  size: number,
  content = '',
  color = '#ffffff',
): Phaser.GameObjects.Text {
  return scene.add.text(0, 0, content, {
    fontFamily: getFontFamily(),
    fontSize: `${Math.round(px(size))}px`,
    color,
  })
}
