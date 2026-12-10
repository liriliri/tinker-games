import Phaser from 'phaser'
import { COLORS, TEXT_COLORS } from './constants'
import { s } from '../lib/scale'
import { setCenterHitArea, shade, tweenScale } from '../lib/util'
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
  /** Shows the hover look without a pointer, for controller selection. */
  setHighlighted(active: boolean): void
}

const LIP = 5
/** Corner radius in design pixels: a box shape, not a capsule. */
const RADIUS = 12
/** The gloss band keeps a tighter radius so it stays inside the corners. */
const GLOSS_RADIUS = 7

/**
 * Sticker box button: a dark rim, a darker lip that makes it look raised, a
 * gloss band and outlined white text. Pressing sinks the face into the lip.
 */
export function createButton(
  scene: Phaser.Scene,
  options: ButtonOptions,
): Button {
  const height = options.height ?? 46
  const fontSize = options.fontSize ?? 18
  const color = options.color ?? COLORS.accent
  const hoverColor = options.hoverColor ?? shade(color, 0.2)

  const text = scene.add
    .text(
      0,
      0,
      options.label,
      sharpTextStyle(fontSize, {
        color: options.textColor ?? TEXT_COLORS.onAccent,
        fontStyle: 'bold',
        stroke: TEXT_COLORS.outline,
        strokeThickness: s(4),
      }),
    )
    .setOrigin(0.5)

  const width = Math.max(s(options.minWidth ?? 160), text.width + s(40))
  const scaledHeight = s(height)
  const lip = s(LIP)
  const outline = s(2)
  const radius = s(RADIUS)
  const bg = scene.add.graphics()

  const draw = (fill: number, pressed: boolean) => {
    const top = pressed ? lip : 0
    bg.clear()
    bg.fillStyle(COLORS.shadow, 0.35)
    bg.fillRoundedRect(
      -width / 2 - outline,
      -scaledHeight / 2 + lip + s(3) - outline,
      width + outline * 2,
      scaledHeight + outline * 2,
      radius + outline,
    )
    bg.fillStyle(COLORS.outline, 1)
    bg.fillRoundedRect(
      -width / 2 - outline,
      -scaledHeight / 2 + top - outline,
      width + outline * 2,
      scaledHeight + lip + outline * 2,
      radius + outline,
    )
    bg.fillStyle(shade(fill, -0.42), 1)
    bg.fillRoundedRect(
      -width / 2,
      -scaledHeight / 2 + top,
      width,
      scaledHeight + lip,
      radius,
    )
    bg.fillStyle(fill, 1)
    bg.fillRoundedRect(
      -width / 2,
      -scaledHeight / 2 + top,
      width,
      scaledHeight,
      radius,
    )
    bg.fillStyle(0xffffff, 0.3)
    bg.fillRoundedRect(
      -width / 2 + s(8),
      -scaledHeight / 2 + top + s(4),
      width - s(16),
      scaledHeight * 0.4,
      s(GLOSS_RADIUS),
    )
    text.setY(top - s(1))
  }

  draw(color, false)

  const container = scene.add.container(s(options.x), s(options.y), [bg, text])
  setCenterHitArea(container, width, scaledHeight + lip)

  let hovered = false
  let highlighted = false

  const refresh = () => {
    const active = hovered || highlighted
    draw(active ? hoverColor : color, false)
    tweenScale(scene, container, active ? 1.05 : 1)
  }

  container.on('pointerover', () => {
    hovered = true
    refresh()
  })

  container.on('pointerout', () => {
    hovered = false
    refresh()
  })

  container.on('pointerdown', () => {
    scene.tweens.killTweensOf(container)
    container.setScale(1)
    draw(hoverColor, true)
  })

  container.on('pointerup', () => {
    refresh()
    options.onClick()
  })

  container.on('pointerupoutside', () => {
    refresh()
  })

  return {
    container,
    setLabel(label: string) {
      text.setText(label)
    },
    setHighlighted(active: boolean) {
      highlighted = active
      refresh()
    },
  }
}
