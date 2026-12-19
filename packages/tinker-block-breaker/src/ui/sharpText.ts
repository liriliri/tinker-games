import Phaser from 'phaser'
import { getFontFamily } from 'tinker-share/lib/i18n'
import { s } from '../lib/scale'

export function sharpTextStyle(
  designPx: number,
  style: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: getFontFamily(),
    fontSize: `${s(designPx)}px`,
    ...style,
  }
}

export function addSharpText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  content: string,
  designPx: number,
  style: Phaser.Types.GameObjects.Text.TextStyle = {},
) {
  return scene.add.text(x, y, content, sharpTextStyle(designPx, style))
}

/**
 * Scene text placed in design pixels. It registers itself with the tracker
 * so a scene can rebuild or tear down every label it owns in one go.
 */
export function addSceneText(
  scene: Phaser.Scene,
  tracker: Phaser.GameObjects.GameObject[],
  x: number,
  y: number,
  content: string,
  designPx: number,
  style: Phaser.Types.GameObjects.Text.TextStyle = {},
  originX = 0.5,
): Phaser.GameObjects.Text {
  const text = addSharpText(
    scene,
    s(x),
    s(y),
    content,
    designPx,
    style,
  ).setOrigin(originX, 0.5)
  tracker.push(text)
  return text
}
