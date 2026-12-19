import Phaser from 'phaser'
import lpad from 'licia/lpad'
import { COLORS } from '../game/constants'
import { t } from 'tinker-share/lib/i18n'
import { px, view } from '../lib/scale'
import { makeText } from './text'

interface GameOverStats {
  score: number
  wave: number
  accuracy: number
  longestStreak: number
  isPersonalBest: boolean
}

const PANEL_WIDTH = 432
const COLUMN_OFFSET = 228
const VALUE_FONT_SIZE = 30
const CAPTION_FONT_SIZE = 12

/** End-of-run summary shown over the battlefield. */
export class GameOverPanel extends Phaser.GameObjects.Container {
  private readonly captions: Phaser.GameObjects.Text[] = []
  private readonly values: Phaser.GameObjects.Text[] = []
  private readonly bars: Phaser.GameObjects.Rectangle[] = []
  private readonly best: Phaser.GameObjects.Text

  constructor(scene: Phaser.Scene) {
    super(scene, 0, 0)
    for (let i = 0; i < 4; i++) {
      const caption = makeText(this.scene, CAPTION_FONT_SIZE)
      caption.setAlpha(0.5)
      this.captions.push(caption)
      const value = makeText(this.scene, VALUE_FONT_SIZE)
      if (i < 2) value.setColor('#4dfed2')
      this.values.push(value)
    }
    for (let i = 0; i < 2; i++) {
      const bar = scene.add.rectangle(0, 0, px(PANEL_WIDTH), px(2), COLORS.cyan)
      bar.setOrigin(0, 0)
      this.bars.push(bar)
    }
    this.best = makeText(this.scene, 14)
    this.best.setColor('#ff9a3c')
    this.add([...this.captions, ...this.values, ...this.bars, this.best])
    this.setVisible(false)
    this.layout()
  }

  show(stats: GameOverStats): void {
    this.captions[0].setText(t('finalScore').toUpperCase())
    this.captions[1].setText(t('youReached').toUpperCase())
    this.captions[2].setText(t('accuracy').toUpperCase())
    this.captions[3].setText(t('longestStreak').toUpperCase())
    this.values[0].setText(lpad(String(stats.score), 6, '0'))
    this.values[1].setText(
      `${t('wave').toUpperCase()} ${lpad(String(stats.wave), 3, '0')}`,
    )
    this.values[2].setText(`${stats.accuracy.toFixed(1)}%`)
    this.values[3].setText(String(stats.longestStreak))
    this.best.setText(
      stats.isPersonalBest ? t('newPersonalBest').toUpperCase() : '',
    )
    this.setVisible(true)
    this.layout()
  }

  layout(): void {
    const left = view.width / 2 - px(PANEL_WIDTH / 2)
    const right = left + px(COLUMN_OFFSET)
    const top = px(25)
    for (const caption of this.captions) {
      caption.setFontSize(Math.round(px(CAPTION_FONT_SIZE)))
    }
    for (const value of this.values) {
      value.setFontSize(Math.round(px(VALUE_FONT_SIZE)))
    }
    this.best.setFontSize(Math.round(px(14)))

    this.captions[0].setPosition(left, top)
    this.captions[1].setPosition(right, top)
    this.values[0].setPosition(left, top + px(25))
    this.values[1].setPosition(right, top + px(25))
    this.bars[0].setPosition(left, top + px(70))
    this.captions[2].setPosition(left, top + px(140))
    this.captions[3].setPosition(right, top + px(140))
    this.values[2].setPosition(left, top + px(165))
    this.values[3].setPosition(right, top + px(165))
    this.bars[1].setPosition(left, top + px(210))
    this.best.setPosition(left, top + px(250))
  }
}
