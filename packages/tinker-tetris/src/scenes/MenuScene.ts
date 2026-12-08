import Phaser from 'phaser'
import { BlockRain } from '../gameObjects/BlockRain'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../lib/layout'
import { RELAYOUT_EVENT, s } from '../lib/scale'
import { t } from '../lib/i18n'
import { getAudio, playSound } from '../lib/audio'
import { getStorage } from '../lib/storage'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { createButton, type Button } from '../ui/createButton'
import { createPanel } from '../ui/createPanel'
import { addSharpText } from '../ui/sharpText'
import { SCENE_GAME, type GameMode } from './GameScene'

export const SCENE_MENU = 'Menu'

export class MenuScene extends Phaser.Scene {
  private rain: BlockRain | null = null
  private soundButton: Button | null = null
  private viewObjects: Phaser.GameObjects.GameObject[] = []

  constructor() {
    super(SCENE_MENU)
  }

  create() {
    this.cameras.main.setBackgroundColor(COLORS.background)
    this.buildView()

    this.events.on(RELAYOUT_EVENT, this.relayout, this)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this)
  }

  update(_time: number, delta: number): void {
    this.rain?.update(delta)
  }

  private buildView(): void {
    this.destroyView()
    this.rain = new BlockRain(this)

    this.addText(DESIGN_WIDTH / 2, 92, t('title'), 62, {
      color: TEXT_COLORS.text,
      fontStyle: 'bold',
      stroke: '#0b0618',
      strokeThickness: 10,
    })

    this.addText(DESIGN_WIDTH / 2, 140, t('subtitle'), 15, {
      color: TEXT_COLORS.mutedText,
    })

    this.addButton(
      t('marathon'),
      DESIGN_WIDTH / 2 - 110,
      232,
      COLORS.accent,
      () => this.startGame('solo'),
    )
    this.addButton(
      t('versus'),
      DESIGN_WIDTH / 2 + 110,
      232,
      COLORS.accentAlt,
      () => this.startGame('versus'),
    )

    this.buildHelpPanel()

    this.addText(
      40,
      DESIGN_HEIGHT - 34,
      t('best') + '  ' + getStorage(this).getBestScore(),
      15,
      { color: TEXT_COLORS.mutedText },
      0,
    )

    this.soundButton = this.addButton(
      this.soundText(),
      DESIGN_WIDTH - 40,
      DESIGN_HEIGHT - 34,
      COLORS.panelLight,
      () => this.toggleSound(),
      {
        minWidth: 120,
        height: 34,
        fontSize: 13,
        textColor: TEXT_COLORS.text,
      },
    )
  }

  private destroyView(): void {
    for (const object of this.viewObjects) object.destroy()
    this.viewObjects = []
    this.rain?.destroy()
    this.rain = null
    this.soundButton = null
  }

  private buildHelpPanel(): void {
    const panelWidth = 620
    const panelHeight = 150
    const x = (DESIGN_WIDTH - panelWidth) / 2
    const y = 310
    this.viewObjects.push(createPanel(this, x, y, panelWidth, panelHeight))

    this.addText(x + panelWidth / 2, y + 22, t('howToPlay'), 14, {
      color: TEXT_COLORS.highlight,
      fontStyle: 'bold',
    })

    this.addText(
      x + 30,
      y + 56,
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
      y + 94,
      t('controlP1'),
      13,
      {
        color: TEXT_COLORS.accent,
      },
      0,
    )

    this.addText(
      x + 30,
      y + 116,
      t('controlP2'),
      13,
      {
        color: TEXT_COLORS.accentAlt,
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
    const text = addSharpText(this, s(x), s(y), content, size, style).setOrigin(
      originX,
      0.5,
    )
    this.viewObjects.push(text)
    return text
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
