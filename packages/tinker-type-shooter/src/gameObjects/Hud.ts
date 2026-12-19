import Phaser from 'phaser'
import clamp from 'licia/clamp'
import lpad from 'licia/lpad'
import { COLORS, IDLE_HINT_DELAY, TEXTURE_PIXEL_RATIO } from '../game/constants'
import { t, tf } from 'tinker-share/lib/i18n'
import { px, view } from '../lib/scale'
import { makeText } from './text'

export interface HudState {
  streak: number
  /** Seconds since the player last typed. */
  idle: number
  /** Seconds left before the next wave starts, or null while a wave runs. */
  waveEnd: number | null
  score: number
  wave: number
}

const MULTIPLIER_SHOW_TIME = 2
const BANNER_Y = 276
const BANNER_WIDTH = 276
const BANNER_DROP = 250

/** In-game overlay: EMP charges, streak bar, idle hint and the wave banner. */
export class Hud extends Phaser.GameObjects.Container {
  private readonly pauseIcon: Phaser.GameObjects.Image
  private readonly pauseZone: Phaser.GameObjects.Zone
  private readonly empIcon: Phaser.GameObjects.Image
  private readonly empCount: Phaser.GameObjects.Text
  private readonly bar: Phaser.GameObjects.Rectangle
  private readonly multiplier: Phaser.GameObjects.Text
  private readonly hint: Phaser.GameObjects.Text
  private readonly bannerTitle: Phaser.GameObjects.Text
  private readonly bannerBar: Phaser.GameObjects.Rectangle
  private readonly bannerScore: Phaser.GameObjects.Text
  private multiplierTimer = 0

  constructor(scene: Phaser.Scene, onPause: () => void) {
    super(scene, 0, 0)
    this.pauseIcon = scene.add.image(0, 0, 'pauseIcon')
    this.pauseIcon.setAlpha(0.15)
    this.pauseZone = scene.add.zone(0, 0, px(64), px(64))
    this.pauseZone.setOrigin(0, 0).setInteractive({ useHandCursor: true })
    this.pauseZone.on('pointerdown', onPause)
    this.empIcon = scene.add.image(0, 0, 'empIcon')
    this.empCount = makeText(this.scene, 18)
    this.empCount.setOrigin(0.5, 0)
    this.bar = scene.add.rectangle(0, 0, 1, px(2), COLORS.cyan)
    this.bar.setOrigin(0, 0)
    this.multiplier = makeText(this.scene, 18)
    this.multiplier.setColor('#ff9a3c')
    this.multiplier.setVisible(false)
    this.hint = makeText(this.scene, 18)
    this.hint.setAlign('center').setOrigin(0.5, 0).setVisible(false)
    this.bannerTitle = makeText(this.scene, 36)
    this.bannerTitle.setColor('#4dfed2').setVisible(false)
    this.bannerBar = scene.add.rectangle(
      0,
      0,
      px(BANNER_WIDTH),
      px(2),
      COLORS.cyan,
    )
    this.bannerBar.setOrigin(0, 0).setVisible(false)
    this.bannerScore = makeText(this.scene, 18)
    this.bannerScore.setVisible(false)
    this.add([
      this.pauseIcon,
      this.pauseZone,
      this.empIcon,
      this.empCount,
      this.bar,
      this.multiplier,
      this.hint,
      this.bannerTitle,
      this.bannerBar,
      this.bannerScore,
    ])
    this.layout()
  }

  layout(): void {
    const scale = view.unit / TEXTURE_PIXEL_RATIO
    this.pauseIcon.setPosition(px(28), px(28)).setScale(scale)
    // The hit area is fixed when the zone becomes interactive, so resize both.
    this.pauseZone.setSize(px(64), px(64))
    const hitArea = this.pauseZone.input?.hitArea as
      Phaser.Geom.Rectangle | undefined
    hitArea?.setSize(px(64), px(64))
    this.empIcon
      .setPosition(view.width - px(58), view.height - px(64))
      .setScale(scale)
    this.empCount.setPosition(view.width - px(58), view.height - px(36))
    this.hint
      .setPosition(view.width / 2, view.height - px(180))
      .setText(t('hint'))
    for (const text of [
      this.empCount,
      this.multiplier,
      this.hint,
      this.bannerScore,
    ]) {
      text.setFontSize(Math.round(px(18)))
    }
    this.bannerTitle.setFontSize(Math.round(px(36)))
  }

  setEmps(count: number): void {
    this.empCount.setText(String(count))
    this.empIcon.setAlpha(count ? 1 : 0.7)
  }

  showMultiplier(multiplier: number): void {
    this.multiplier.setText(`x${multiplier}`).setVisible(true)
    this.multiplierTimer = MULTIPLIER_SHOW_TIME
  }

  update(dt: number, state: HudState): void {
    const fill = state.streak > 0 ? 1 - 75 / (75 + state.streak * 2) : 0
    this.bar.setVisible(fill > 0)
    this.bar.setSize(Math.max(view.width * fill, 1), px(2))
    this.bar.setPosition(0, view.height - px(2))

    if (this.multiplierTimer > 0) {
      this.multiplierTimer -= dt
      this.multiplier
        .setVisible(true)
        .setAlpha(clamp(1 - this.multiplierTimer, 0, 1))
        .setPosition(view.width * fill - px(30), view.height - px(24))
    } else {
      this.multiplier.setVisible(false)
    }

    const hintAlpha = clamp(state.idle - IDLE_HINT_DELAY, 0, 1)
    this.hint.setVisible(hintAlpha > 0)
    this.hint.setAlpha((Math.sin(state.idle * 4) * 0.25 + 0.75) * hintAlpha)

    this.updateBanner(state)
  }

  private updateBanner(state: HudState): void {
    const remaining = state.waveEnd
    const visible = remaining !== null
    this.bannerTitle.setVisible(visible)
    this.bannerBar.setVisible(visible)
    this.bannerScore.setVisible(visible)
    if (remaining === null) return

    const alpha =
      remaining > 1.7
        ? clamp((2 - remaining) / 0.3, 0, 1)
        : remaining < 1
          ? clamp(remaining, 0, 1)
          : 1
    const y =
      BANNER_Y +
      (remaining < 1 ? (1 - Math.cos(1 - remaining)) * BANNER_DROP : 0)
    const left = view.width / 2 - px(BANNER_WIDTH / 2)
    this.bannerTitle
      .setText(
        tf('waveClear', { n: lpad(String(state.wave), 3, '0') }).toUpperCase(),
      )
      .setPosition(left, px(y))
      .setAlpha(alpha)
    this.bannerBar.setPosition(left, px(y + 48)).setAlpha(alpha)
    this.bannerScore
      .setText(
        `${t('score').toUpperCase()}: ${lpad(String(state.score), 6, '0')}`,
      )
      .setPosition(left, px(y * 1.2 + 10))
      .setAlpha(alpha)
  }
}
