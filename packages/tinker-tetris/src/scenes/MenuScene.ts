import Phaser from 'phaser'
import { Backdrop } from '../gameObjects/Backdrop'
import { BlockRain } from '../gameObjects/BlockRain'
import { DESIGN_WIDTH } from '../lib/layout'
import { RELAYOUT_EVENT, s } from '../lib/scale'
import { t } from '../lib/i18n'
import { playSound } from '../lib/audio'
import { bindMenuGamepad, type GamepadBinding } from '../lib/input'
import { toCss } from '../lib/util'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { createButton, type Button } from '../ui/createButton'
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
  private viewObjects: Phaser.GameObjects.GameObject[] = []
  private logoLetters: Phaser.GameObjects.Text[] = []
  private modeButtons: Button[] = []
  private selectedMode = 0
  private gamepadConnected = false
  private gamepadHint: Phaser.GameObjects.Text | null = null
  private padBinding: GamepadBinding | null = null

  constructor() {
    super(SCENE_MENU)
  }

  create() {
    this.cameras.main.setBackgroundColor(COLORS.skyTop)

    // A controller can already be plugged in, so its state has to be known
    // before the view is built.
    const gamepad = this.input.gamepad
    if (gamepad) {
      this.gamepadConnected = gamepad.total > 0
      gamepad.on('connected', this.onGamepadChange, this)
      gamepad.on('disconnected', this.onGamepadChange, this)
    }

    this.buildView()

    this.padBinding = bindMenuGamepad(this, 0, {
      onNavigate: (direction) =>
        this.moveSelection(direction === 'up' ? -1 : 1),
      onConfirm: () => this.confirmSelection(),
    })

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

    this.buildLogo(132)

    this.addText(DESIGN_WIDTH / 2, 198, t('subtitle'), 16, {
      color: TEXT_COLORS.text,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.outline,
      strokeThickness: s(4),
    })

    // The two modes stack down the middle of the screen.
    this.modeButtons = [
      this.addButton(
        t('marathon'),
        DESIGN_WIDTH / 2,
        280,
        COLORS.accentAlt,
        () => this.startGame('solo'),
        { minWidth: 200 },
      ),
      this.addButton(
        t('versus'),
        DESIGN_WIDTH / 2,
        344,
        COLORS.accent,
        () => this.startGame('versus'),
        { minWidth: 200 },
      ),
    ]
    if (this.gamepadConnected) {
      this.modeButtons[this.selectedMode]?.setHighlighted(true)
    }

    this.buildControlHint()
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
    this.modeButtons = []
    this.gamepadHint = null
  }

  /**
   * A single line at the bottom of the sky listing the keys of both players.
   */
  private buildControlHint(): void {
    this.gamepadHint = this.addText(
      DESIGN_WIDTH / 2,
      486,
      t('gamepadHint'),
      12,
      {
        color: TEXT_COLORS.onSky,
        stroke: TEXT_COLORS.onSkyOutline,
        strokeThickness: s(3),
      },
    )
    this.gamepadHint.setVisible(this.gamepadConnected)

    this.addText(
      DESIGN_WIDTH / 2,
      512,
      t('controlP1') + '  ·  ' + t('controlP2'),
      13,
      {
        color: TEXT_COLORS.onSky,
        stroke: TEXT_COLORS.onSkyOutline,
        strokeThickness: s(3),
      },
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

  private startGame(mode: GameMode): void {
    playSound('select')
    this.scene.start(SCENE_GAME, { mode })
  }

  /** The render scale changed, so every drawn element has to be rebuilt. */
  private relayout(): void {
    this.buildView()
  }

  /** Moves the controller selection between the mode buttons. */
  private moveSelection(delta: number): void {
    const count = this.modeButtons.length
    if (count === 0) return
    this.modeButtons[this.selectedMode]?.setHighlighted(false)
    this.selectedMode = (this.selectedMode + delta + count) % count
    this.modeButtons[this.selectedMode]?.setHighlighted(true)
  }

  private confirmSelection(): void {
    this.startGame(this.selectedMode === 0 ? 'solo' : 'versus')
  }

  /** A controller shows the hint and marks the selected button. */
  private onGamepadChange(): void {
    this.gamepadConnected = (this.input.gamepad?.total ?? 0) > 0
    this.modeButtons[this.selectedMode]?.setHighlighted(this.gamepadConnected)
    this.gamepadHint?.setVisible(this.gamepadConnected)
  }

  private cleanup(): void {
    this.events.off(RELAYOUT_EVENT, this.relayout, this)
    const gamepad = this.input.gamepad
    gamepad?.off('connected', this.onGamepadChange, this)
    gamepad?.off('disconnected', this.onGamepadChange, this)
    this.padBinding?.destroy()
    this.padBinding = null
    this.destroyView()
  }
}
