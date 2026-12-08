import Phaser from 'phaser'
import { COLORS, TEXT_COLORS } from './constants'
import { s } from '../lib/scale'
import {
  fillSmoothRoundedRect,
  setCenterHitArea,
  tweenScale,
} from '../lib/util'
import { sharpTextStyle } from './sharpText'

interface ButtonOptions {
  label: string
  x: number
  y: number
  minWidth?: number
  height?: number
  fontSize?: number
  color?: number
  hoverColor?: number
  textColor?: string
  onClick: () => void
}

export interface Button {
  container: Phaser.GameObjects.Container
  setLabel(label: string): void
  destroy(): void
}

export function createButton(
  scene: Phaser.Scene,
  options: ButtonOptions,
): Button {
  const height = options.height ?? 46
  const fontSize = options.fontSize ?? 18
  const color = options.color ?? COLORS.accent
  const hoverColor = options.hoverColor ?? COLORS.accentAlt

  const text = scene.add
    .text(
      0,
      0,
      options.label,
      sharpTextStyle(fontSize, {
        color: options.textColor ?? TEXT_COLORS.dark,
        fontStyle: 'bold',
      }),
    )
    .setOrigin(0.5)

  const width = Math.max(s(options.minWidth ?? 160), text.width + s(36))
  const scaledHeight = s(height)
  const bg = scene.add.graphics()

  const draw = (fill: number) => {
    bg.clear()
    fillSmoothRoundedRect(
      bg,
      -width / 2,
      -scaledHeight / 2,
      width,
      scaledHeight,
      s(12),
      fill,
    )
  }

  draw(color)

  const container = scene.add.container(s(options.x), s(options.y), [bg, text])
  setCenterHitArea(container, width, scaledHeight)

  let hovered = false

  container.on('pointerover', () => {
    hovered = true
    draw(hoverColor)
    tweenScale(scene, container, 1.05)
  })

  container.on('pointerout', () => {
    hovered = false
    draw(color)
    tweenScale(scene, container, 1)
  })

  container.on('pointerdown', () => {
    scene.tweens.killTweensOf(container)
    container.setScale(0.96)
  })

  container.on('pointerup', () => {
    if (hovered) {
      draw(hoverColor)
      tweenScale(scene, container, 1.05)
    } else {
      draw(color)
      tweenScale(scene, container, 1)
    }
  })

  container.on('pointerupoutside', () => {
    draw(color)
    tweenScale(scene, container, 1)
  })

  container.on('pointerup', () => {
    options.onClick()
  })

  return {
    container,
    setLabel(label: string) {
      text.setText(label)
    },
    destroy() {
      container.destroy()
    },
  }
}
