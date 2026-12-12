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
  /** Draws the button as a dark block with a neon rim instead of a solid one. */
  quiet?: boolean
  onClick: () => void
}

export interface Button {
  container: Phaser.GameObjects.Container
  setLabel(label: string): void
}

/** Thickness of the base that makes the face look raised. */
const LIP = 6
/** How far the face sinks into the base while the button is held. */
const PRESS = 4
/** Buttons are chunky rounded blocks; a full pill reads as a web button. */
const RADIUS = 12

/**
 * Arcade button: a raised block with a dark base under the face, a glow in
 * its colour and a gloss band on top. Pressing sinks the face into the base.
 */
export function createButton(
  scene: Phaser.Scene,
  options: ButtonOptions,
): Button {
  const height = options.height ?? 50
  const fontSize = options.fontSize ?? 18
  const color = options.color ?? COLORS.accent
  const hoverColor = options.hoverColor ?? shade(color, 0.22)
  const quiet = options.quiet ?? false

  const text = scene.add
    .text(
      0,
      0,
      options.label,
      sharpTextStyle(fontSize, {
        color:
          options.textColor ??
          (quiet ? TEXT_COLORS.text : TEXT_COLORS.onAccent),
        fontStyle: 'bold',
        stroke: TEXT_COLORS.outline,
        strokeThickness: s(3),
      }),
    )
    .setOrigin(0.5)

  const width = Math.max(s(options.minWidth ?? 160), text.width + s(44))
  const scaledHeight = s(height)
  const radius = s(RADIUS)
  const bg = scene.add.graphics()

  const draw = (fill: number, pressed: boolean) => {
    const sink = pressed ? s(PRESS) : 0
    const left = -width / 2
    const top = -scaledHeight / 2
    const faceHeight = scaledHeight - s(LIP)
    const faceTop = top + sink
    bg.clear()

    bg.fillStyle(COLORS.shadow, 0.45)
    bg.fillRoundedRect(
      left,
      top + s(LIP + 4),
      width,
      scaledHeight - s(LIP),
      radius,
    )

    bg.fillStyle(fill, pressed ? 0.14 : 0.26)
    bg.fillRoundedRect(
      left - s(4),
      faceTop - s(4),
      width + s(8),
      faceHeight + s(8),
      radius + s(4),
    )

    bg.fillStyle(shade(fill, -0.55), 1)
    bg.fillRoundedRect(left, top + s(LIP), width, scaledHeight - s(LIP), radius)

    if (quiet) {
      bg.fillStyle(COLORS.panelDark, 1)
      bg.fillRoundedRect(left, faceTop, width, faceHeight, radius)
      bg.fillStyle(fill, pressed ? 0.4 : 0.22)
      bg.fillRoundedRect(left, faceTop, width, faceHeight, radius)
    } else {
      bg.fillStyle(fill, 1)
      bg.fillRoundedRect(left, faceTop, width, faceHeight, radius)
      bg.fillStyle(0xffffff, 0.24)
      bg.fillRoundedRect(
        left + s(5),
        faceTop + s(4),
        width - s(10),
        faceHeight * 0.4,
        Math.max(1, radius - s(4)),
      )
    }

    bg.lineStyle(
      Math.max(1, s(2)),
      quiet ? fill : shade(fill, -0.6),
      quiet ? 0.95 : 0.9,
    )
    bg.strokeRoundedRect(left, faceTop, width, faceHeight, radius)

    text.setY(faceTop + faceHeight / 2)
  }

  draw(color, false)

  const container = scene.add.container(s(options.x), s(options.y), [bg, text])
  setCenterHitArea(container, width, scaledHeight)

  let hovered = false

  const refresh = () => {
    draw(hovered ? hoverColor : color, false)
    tweenScale(scene, container, hovered ? 1.04 : 1)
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
  }
}
