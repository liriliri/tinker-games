import Phaser from 'phaser'
import { s } from '../../lib/scale'
import { formatPoints, toCss } from '../../lib/util'
import { COLORS, TEXT_COLORS } from '../../ui/constants'
import { addSharpText } from '../../ui/sharpText'
import {
  FAST_FACTOR,
  FIELD_BOTTOM,
  FIELD_LEFT,
  FIELD_RIGHT,
  MAX_LIVES_SHOWN,
  MULTIPLIER_DURATION,
  POWER_UP_BAD,
  POWER_UP_LETTER,
  SLOW_FACTOR,
  type PaddleMode,
} from '../constants'
import {
  LEFT_PANEL_X,
  PANEL_HEIGHT,
  PANEL_TOP,
  PANEL_WIDTH,
  RIGHT_PANEL_X,
} from '../../lib/layout'

export interface HudState {
  level: number
  world: 1 | 2
  score: number
  best: number
  lives: number
  multiplier: number
  multiplierTime: number
  mode: PaddleMode
  shattered: boolean
  blaster: number
  catcher: number
  speedMod: number
  guardian: { name: string; hp: number; maxHp: number } | null
}

export interface HudLabels {
  stage: string
  world1: string
  world2: string
  score: string
  best: string
  lives: string
  powerUps: string
  /** The one-line reminder of the keys, shown at the foot of a panel. */
  controls: string
}

const MAX_CHIPS = 5
/** Vertical pitch of the active power-up lines. */
const CHIP_STEP = 24
const PANEL_PADDING = 16
const LEFT_CENTER = LEFT_PANEL_X + PANEL_WIDTH / 2
const RIGHT_CENTER = RIGHT_PANEL_X + PANEL_WIDTH / 2
/** Distance from the top of a column to its second block of read-outs. */
const FIRST_DIVIDER = 108

interface Chip {
  text: Phaser.GameObjects.Text
  value: string
}

/**
 * The read-outs beside the field, as in the classic: stage, world, lives
 * and whatever is currently active on the left, score, multiplier and best
 * score on the right. They are bare text on the sky, without a frame, so
 * the field stays the only boxed thing on screen. The guardian's health
 * runs along the bottom of the field when one is on it.
 */
export class HudPanel {
  private readonly dynamic: Phaser.GameObjects.Graphics
  private readonly stageLabel: Phaser.GameObjects.Text
  private readonly stageValue: Phaser.GameObjects.Text
  private readonly worldValue: Phaser.GameObjects.Text
  private readonly livesLabel: Phaser.GameObjects.Text
  private readonly powerUpsLabel: Phaser.GameObjects.Text
  private readonly scoreLabel: Phaser.GameObjects.Text
  private readonly scoreValue: Phaser.GameObjects.Text
  private readonly bestLabel: Phaser.GameObjects.Text
  private readonly bestValue: Phaser.GameObjects.Text
  private readonly multiplierText: Phaser.GameObjects.Text
  private readonly controlsText: Phaser.GameObjects.Text
  private readonly guardianText: Phaser.GameObjects.Text
  private readonly chips: Chip[] = []
  private labels: HudLabels = {
    stage: '',
    world1: '',
    world2: '',
    score: '',
    best: '',
    lives: '',
    powerUps: '',
    controls: '',
  }
  private world = 0
  private scoreSize = 0

  constructor(private readonly scene: Phaser.Scene) {
    this.dynamic = scene.add.graphics()

    const top = PANEL_TOP
    this.stageLabel = this.text(
      LEFT_CENTER,
      top + 24,
      10,
      TEXT_COLORS.mutedText,
    )
    this.stageValue = this.text(LEFT_CENTER, top + 58, 34, TEXT_COLORS.text)
    this.worldValue = this.text(
      LEFT_CENTER,
      top + 88,
      11,
      TEXT_COLORS.accentAlt,
    )
    this.livesLabel = this.text(
      LEFT_CENTER,
      top + FIRST_DIVIDER + 22,
      10,
      TEXT_COLORS.mutedText,
    )
    this.powerUpsLabel = this.text(
      LEFT_CENTER,
      top + FIRST_DIVIDER + 92,
      10,
      TEXT_COLORS.mutedText,
    )

    this.scoreLabel = this.text(
      RIGHT_CENTER,
      top + 24,
      10,
      TEXT_COLORS.mutedText,
    )
    this.scoreValue = this.text(RIGHT_CENTER, top + 56, 24, TEXT_COLORS.text)
    this.multiplierText = this.text(
      RIGHT_CENTER,
      top + 86,
      14,
      TEXT_COLORS.highlight,
    )
    this.bestLabel = this.text(
      RIGHT_CENTER,
      top + FIRST_DIVIDER + 22,
      10,
      TEXT_COLORS.mutedText,
    )
    this.bestValue = this.text(
      RIGHT_CENTER,
      top + FIRST_DIVIDER + 46,
      16,
      TEXT_COLORS.mutedText,
    )

    // The foot of each panel carries a reminder, so a tall panel never
    // looks half empty.
    const foot = PANEL_TOP + PANEL_HEIGHT
    this.controlsText = addSharpText(
      this.scene,
      s(LEFT_CENTER),
      s(foot - 46),
      '',
      10,
      {
        color: TEXT_COLORS.mutedText,
        fontStyle: 'bold',
        align: 'center',
        lineSpacing: s(4),
        wordWrap: { width: s(PANEL_WIDTH - PANEL_PADDING * 2) },
      },
    ).setOrigin(0.5)
    this.guardianText = this.text(
      (FIELD_LEFT + FIELD_RIGHT) / 2,
      FIELD_BOTTOM - 42,
      10,
      TEXT_COLORS.danger,
    )

    for (let i = 0; i < MAX_CHIPS; i++) {
      const text = this.text(0, 0, 11, TEXT_COLORS.text).setVisible(false)
      this.chips.push({ text, value: '' })
    }
  }

  setLabels(labels: HudLabels): void {
    this.labels = labels
    this.world = 0
    this.stageLabel.setText(labels.stage)
    this.scoreLabel.setText(labels.score)
    this.bestLabel.setText(labels.best)
    this.livesLabel.setText(labels.lives)
    this.powerUpsLabel.setText(labels.powerUps)
    this.controlsText.setText(labels.controls)
  }

  update(state: HudState): void {
    const gfx = this.dynamic
    gfx.clear()

    this.stageValue.setText(String(state.level))
    if (this.world !== state.world) {
      this.world = state.world
      this.worldValue.setText(
        state.world === 2 ? this.labels.world2 : this.labels.world1,
      )
    }

    this.drawScore(state)
    this.drawLives(gfx, state)
    this.drawMultiplier(gfx, state)
    this.drawChips(state)
    this.drawGuardian(gfx, state)
  }

  destroy(): void {
    this.dynamic.destroy()
    this.stageLabel.destroy()
    this.stageValue.destroy()
    this.worldValue.destroy()
    this.livesLabel.destroy()
    this.powerUpsLabel.destroy()
    this.scoreLabel.destroy()
    this.scoreValue.destroy()
    this.bestLabel.destroy()
    this.bestValue.destroy()
    this.multiplierText.destroy()
    this.controlsText.destroy()
    this.guardianText.destroy()
    for (const chip of this.chips) chip.text.destroy()
  }

  private text(
    x: number,
    y: number,
    size: number,
    color: string,
  ): Phaser.GameObjects.Text {
    return addSharpText(this.scene, s(x), s(y), '', size, {
      color,
      fontStyle: 'bold',
    }).setOrigin(0.5)
  }

  /** The score shrinks as it grows, so a long run still fits the panel. */
  private drawScore(state: HudState): void {
    const digits = formatPoints(state.score).length
    const size = digits <= 6 ? 24 : digits <= 8 ? 20 : 16
    if (size !== this.scoreSize) {
      this.scoreSize = size
      this.scoreValue.setFontSize(s(size))
    }
    this.scoreValue.setText(formatPoints(state.score))
    this.bestValue.setText(formatPoints(state.best))
  }

  /** Lives are drawn as balls, so the count reads at a glance. */
  private drawLives(gfx: Phaser.GameObjects.Graphics, state: HudState): void {
    const shown = Math.min(state.lives, MAX_LIVES_SHOWN)
    const cy = s(PANEL_TOP + FIRST_DIVIDER + 46)
    for (let i = 0; i < shown; i++) {
      const cx = s(LEFT_CENTER + (i - (shown - 1) / 2) * 14)
      gfx.fillStyle(COLORS.ball, 0.25)
      gfx.fillCircle(cx, cy, s(7))
      gfx.fillStyle(COLORS.ball, 1)
      gfx.fillCircle(cx, cy, s(5))
    }
  }

  private drawMultiplier(
    gfx: Phaser.GameObjects.Graphics,
    state: HudState,
  ): void {
    const active = state.multiplier > 1
    this.multiplierText.setVisible(active)
    if (!active) return

    const cx = RIGHT_CENTER
    const cy = PANEL_TOP + 86
    const half = 30
    const ratio = Math.min(1, state.multiplierTime / MULTIPLIER_DURATION)

    // A thin line under the number shows how long the multiplier lasts,
    // so the read-out needs no pill around it.
    const lineY = s(cy + 13)
    const thickness = Math.max(1, s(2))
    gfx.fillStyle(COLORS.highlight, 0.25)
    gfx.fillRect(s(cx - half), lineY, s(half * 2), thickness)
    gfx.fillStyle(COLORS.highlight, 1)
    gfx.fillRect(s(cx - half), lineY, s(half * 2 * ratio), thickness)
    this.multiplierText.setText('x' + state.multiplier)
  }

  /** Active power-ups stack down the left column as plain coloured text. */
  private drawChips(state: HudState): void {
    const active: { label: string; color: number }[] = []

    if (state.mode !== 'normal' && !state.shattered) {
      active.push({
        label: POWER_UP_LETTER[state.mode],
        color: POWER_UP_BAD[state.mode] ? COLORS.danger : COLORS.accentAlt,
      })
    }
    if (state.blaster > 0) {
      active.push({
        label: 'B ' + Math.ceil(state.blaster) + 's',
        color: COLORS.ballBlaster,
      })
    }
    if (state.catcher > 0) {
      active.push({ label: 'C x' + state.catcher, color: COLORS.success })
    }
    if (state.speedMod === SLOW_FACTOR) {
      active.push({ label: 'S', color: COLORS.accentAlt })
    } else if (state.speedMod === FAST_FACTOR) {
      active.push({ label: 'F', color: COLORS.danger })
    }

    for (let i = 0; i < MAX_CHIPS; i++) {
      const chip = this.chips[i]
      const entry = active[i]
      if (!entry) {
        chip.text.setVisible(false)
        continue
      }

      if (chip.value !== entry.label) {
        chip.value = entry.label
        chip.text.setText(entry.label)
        chip.text.setColor(toCss(entry.color))
      }
      chip.text.setPosition(
        s(LEFT_CENTER),
        s(PANEL_TOP + FIRST_DIVIDER + 116 + i * CHIP_STEP),
      )
      chip.text.setVisible(true)
    }
  }

  private drawGuardian(
    gfx: Phaser.GameObjects.Graphics,
    state: HudState,
  ): void {
    const guardian = state.guardian
    this.guardianText.setVisible(guardian !== null)
    if (!guardian) return

    const left = FIELD_LEFT + 36
    const width = FIELD_RIGHT - FIELD_LEFT - 72
    const top = FIELD_BOTTOM - 30
    const ratio = Math.max(0, guardian.hp / guardian.maxHp)

    gfx.fillStyle(COLORS.panelDark, 0.85)
    gfx.fillRoundedRect(s(left), s(top), s(width), s(9), s(4.5))
    gfx.fillStyle(COLORS.danger, 1)
    gfx.fillRoundedRect(
      s(left),
      s(top),
      s(Math.max(9, width * ratio)),
      s(9),
      s(4.5),
    )
    gfx.lineStyle(Math.max(1, s(1)), COLORS.danger, 0.8)
    gfx.strokeRoundedRect(s(left), s(top), s(width), s(9), s(4.5))

    this.guardianText.setText(guardian.name)
  }
}
