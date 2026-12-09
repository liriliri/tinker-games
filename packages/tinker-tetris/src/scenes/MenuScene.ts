import Phaser from 'phaser'
import { Backdrop } from '../gameObjects/Backdrop'
import { BlockRain } from '../gameObjects/BlockRain'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../lib/layout'
import { RELAYOUT_EVENT, s } from '../lib/scale'
import { t } from '../lib/i18n'
import { getAudio, playSound } from '../lib/audio'
import { getStorage } from '../lib/storage'
import { toCss } from '../lib/util'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { createButton, type Button } from '../ui/createButton'
import { createPanel } from '../ui/createPanel'
import { addSceneText, addSharpText } from '../ui/sharpText'
import { SCENE_GAME, type GameMode } from './GameScene'

export const SCENE_MENU = 'Menu'

const LOGO_SIZE = 64
const LOGO_COLORS = [
  COLORS.player1,
  COLORS.highlight,
  0xb05cff,
  0x4ade4a,
  COLORS.player2,
  0xff9838,
  COLORS.accentAlt,
]

export class MenuScene extends Phaser.Scene {
  private rain: BlockRain | null = null
  private backdrop: Backdrop | null = null
  private soundButton: Button | null = null
  private viewObjects: Phaser.GameObjects.GameObject[] = []
  private logoLetters: Phaser.GameObjects.Text[] = []

  constructor() {
    super(SCENE_MENU)
  }

  create() {
    this.cameras.main.setBackgroundColor(COLORS.skyTop)
    this.buildView()

    this.events.on(RELAYOUT_EVENT, this.relayout, this)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this)
  }

  update(_time: number, delta: number): void {
    this.rain?.update(delta)
    this.backdrop?.update(delta)
  }

  private buildView(): void {
    this.destroyView()
    this.backdrop = new Backdrop(this, { variant: 'menu' })
    this.rain = new BlockRain(this, { count: 14, alpha: 0.55 })

    this.buildLogo(94)

    this.addText(DESIGN_WIDTH / 2, 158, t('subtitle'), 16, {
      color: TEXT_COLORS.text,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.outline,
      strokeThickness: s(4),
    })

    this.addButton(
      t('marathon'),
      DESIGN_WIDTH / 2 - 110,
      236,
      COLORS.accentAlt,
      () => this.startGame('solo'),
    )
    this.addButton(
      t('versus'),
      DESIGN_WIDTH / 2 + 110,
      236,
      COLORS.accent,
      () => this.startGame('versus'),
    )

    this.buildHelpPanel()

    this.addText(
      40,
      DESIGN_HEIGHT - 34,
      t('best') + '  ' + getStorage(this).getBestScore(),
      15,
      {
        color: TEXT_COLORS.onSky,
        fontStyle: 'bold',
        stroke: TEXT_COLORS.onSkyOutline,
        strokeThickness: s(4),
      },
      0,
    )

    this.soundButton = this.addButton(
      this.soundText(),
      DESIGN_WIDTH - 80,
      DESIGN_HEIGHT - 34,
      COLORS.panelLight,
      () => this.toggleSound(),
      {
        minWidth: 120,
        height: 34,
        fontSize: 13,
      },
    )
  }

  /**
   * Sticker logo: every letter gets its own colour, a thick dark rim behind
   * a thin white edge, a small tilt and a pop-in bounce.
   */
  private buildLogo(centerY: number): void {
    const letters = Array.from(t('title'))
    const faces = letters.map((letter, index) => {
      const color = toCss(LOGO_COLORS[index % LOGO_COLORS.length])
      const rim = addSharpText(this, 0, 0, letter, LOGO_SIZE, {
        color: TEXT_COLORS.outline,
        fontStyle: 'bold',
        stroke: TEXT_COLORS.outline,
        strokeThickness: s(18),
      }).setOrigin(0.5)
      const face = addSharpText(this, 0, 0, letter, LOGO_SIZE, {
        color,
        fontStyle: 'bold',
        stroke: '#ffffff',
        strokeThickness: s(3),
      }).setOrigin(0.5)
      this.viewObjects.push(rim, face)
      this.logoLetters.push(rim, face)
      return { rim, face, advance: face.width - s(LOGO_SIZE * 0.16) }
    })

    const total = faces.reduce((sum, item) => sum + item.advance, 0)
    let cursor = DESIGN_WIDTH / 2 - total / 2
    faces.forEach(({ rim, face, advance }, index) => {
      const x = cursor + advance / 2
      cursor += advance
      const tilt = index % 2 === 0 ? -5 : 5
      const y = centerY + (index % 2 === 0 ? -4 : 4)
      for (const text of [rim, face]) {
        text.setPosition(s(x), s(y))
        text.setAngle(tilt)
        text.setScale(0)
      }
      this.tweens.add({
        targets: [rim, face],
        scaleX: 1,
        scaleY: 1,
        duration: 320,
        delay: 70 * index,
        ease: 'Back.easeOut',
      })
    })
  }

  private destroyView(): void {
    this.tweens.killTweensOf(this.logoLetters)
    this.logoLetters = []
    for (const object of this.viewObjects) object.destroy()
    this.viewObjects = []
    this.rain?.destroy()
    this.rain = null
    this.backdrop?.destroy()
    this.backdrop = null
    this.soundButton = null
  }

  private buildHelpPanel(): void {
    const panelWidth = 620
    const panelHeight = 150
    const x = (DESIGN_WIDTH - panelWidth) / 2
    const y = 310
    this.viewObjects.push(createPanel(this, x, y, panelWidth, panelHeight))

    this.addText(x + panelWidth / 2, y + 24, t('howToPlay'), 15, {
      color: TEXT_COLORS.highlight,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.outline,
      strokeThickness: s(4),
    })

    this.addText(
      x + 30,
      y + 58,
      t('soloControls'),
      13,
      {
        color: TEXT_COLORS.text,
        wordWrap: { width: panelWidth - 60 },
      },
      0,
    )

    this.addText(
      x + 30,
      y + 96,
      t('controlP1'),
      13,
      {
        color: TEXT_COLORS.player1,
        fontStyle: 'bold',
      },
      0,
    )

    this.addText(
      x + 30,
      y + 118,
      t('controlP2'),
      13,
      {
        color: TEXT_COLORS.player2,
        fontStyle: 'bold',
      },
      0,
    )
  }

  private addText(
    x: number,
    y: number,
    content: string,
    size: number,
    style: Phaser.Types.GameObjects.Text.TextStyle,
    originX = 0.5,
  ): Phaser.GameObjects.Text {
    return addSceneText(
      this,
      this.viewObjects,
      x,
      y,
      content,
      size,
      style,
      originX,
    )
  }

  private addButton(
    label: string,
    x: number,
    y: number,
    color: number,
    onClick: () => void,
    options: {
      minWidth?: number
      height?: number
      fontSize?: number
      textColor?: string
    } = {},
  ): Button {
    const button = createButton(this, {
      label,
      x,
      y,
      color,
      onClick,
      ...options,
    })
    this.viewObjects.push(button.container)
    return button
  }

  private soundText(): string {
    const enabled = getAudio()?.isEnabled() ?? true
    return enabled ? t('soundOn') : t('soundOff')
  }

  private toggleSound(): void {
    const audio = getAudio()
    if (!audio) return
    const enabled = !audio.isEnabled()
    audio.setEnabled(enabled)
    getStorage(this).setSoundEnabled(enabled)
    if (enabled) playSound('select')
    this.soundButton?.setLabel(this.soundText())
  }

  private startGame(mode: GameMode): void {
    playSound('select')
    this.scene.start(SCENE_GAME, { mode })
  }

  /** The render scale changed, so every drawn element has to be rebuilt. */
  private relayout(): void {
    this.buildView()
  }

  private cleanup(): void {
    this.events.off(RELAYOUT_EVENT, this.relayout, this)
    this.destroyView()
  }
}
