import Phaser from 'phaser'
import { s } from '../../lib/scale'
import { TEXT_COLORS } from '../../ui/constants'
import { sharpTextStyle } from '../../ui/sharpText'

interface AnnouncerOptions {
  x: number
  y: number
  fontSize?: number
}

/** Big centred call-outs such as TETRIS, T-SPIN or PERFECT CLEAR. */
export class Announcer {
  private readonly main: Phaser.GameObjects.Text
  private readonly sub: Phaser.GameObjects.Text
  private hideTimer: Phaser.Time.TimerEvent | null = null

  constructor(
    private readonly scene: Phaser.Scene,
    options: AnnouncerOptions,
  ) {
    const fontSize = options.fontSize ?? 32
    this.main = scene.add
      .text(
        s(options.x),
        s(options.y),
        '',
        sharpTextStyle(fontSize, {
          color: TEXT_COLORS.onBoard,
          fontStyle: 'bold',
          stroke: TEXT_COLORS.outline,
          strokeThickness: s(9),
          shadow: {
            offsetX: 0,
            offsetY: s(4),
            color: TEXT_COLORS.outline,
            blur: 0,
            stroke: true,
            fill: true,
          },
        }),
      )
      .setOrigin(0.5)
      .setAngle(-4)
      .setAlpha(0)
    this.sub = scene.add
      .text(
        s(options.x),
        s(options.y + fontSize * 0.85),
        '',
        sharpTextStyle(fontSize * 0.45, {
          color: TEXT_COLORS.onBoard,
          fontStyle: 'bold',
          stroke: TEXT_COLORS.outline,
          strokeThickness: s(5),
        }),
      )
      .setOrigin(0.5)
      .setAlpha(0)
  }

  show(
    message: string,
    color: string,
    subMessage = '',
    subColor = TEXT_COLORS.onBoard,
    duration = 900,
  ): void {
    this.hideTimer?.remove()
    this.hideTimer = null
    this.scene.tweens.killTweensOf(this.main)
    this.scene.tweens.killTweensOf(this.sub)

    this.main.setText(message)
    this.main.setColor(color)
    this.main.setAlpha(1)
    this.main.setScale(0.4)
    this.sub.setText(subMessage)
    this.sub.setColor(subColor)
    this.sub.setAlpha(subMessage === '' ? 0 : 1)
    this.sub.setScale(0.6)

    this.scene.tweens.add({
      targets: this.main,
      scaleX: 1.15,
      scaleY: 1.15,
      duration: 180,
      ease: 'Back.easeOut',
      onComplete: () => {
        this.scene.tweens.add({
          targets: this.main,
          scaleX: 1,
          scaleY: 1,
          duration: 120,
        })
      },
    })

    this.hideTimer = this.scene.time.delayedCall(duration, () => {
      this.scene.tweens.add({
        targets: [this.main, this.sub],
        alpha: 0,
        duration: 220,
      })
    })
  }

  hide(): void {
    this.hideTimer?.remove()
    this.hideTimer = null
    this.scene.tweens.killTweensOf(this.main)
    this.scene.tweens.killTweensOf(this.sub)
    this.main.setAlpha(0)
    this.sub.setAlpha(0)
  }

  destroy(): void {
    this.hideTimer?.remove()
    this.main.destroy()
    this.sub.destroy()
  }
}
