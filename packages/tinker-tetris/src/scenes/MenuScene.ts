import Phaser from 'phaser'
import { Backdrop } from '../gameObjects/Backdrop'
import { BlockRain } from '../gameObjects/BlockRain'
import { DESIGN_WIDTH } from '../lib/layout'
import { RELAYOUT_EVENT, centerDesignArea, s } from '../lib/scale'
import { getStorage } from '../lib/storage'
import { t } from '../lib/i18n'
import {
  bindMenuGamepad,
  bindMenuKeys,
  type GamepadBinding,
  type PlayerKeyBinding,
} from '../lib/input'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { createButton, type Button } from '../ui/createButton'
import {
  TITLE_CENTER_Y,
  TITLE_HEIGHT,
  TITLE_TEXTURE,
  TITLE_TILT,
} from '../ui/title'
import { addSceneText } from '../ui/sharpText'
import { SCENE_GAME, type GameMode } from './GameScene'

export const SCENE_MENU = 'Menu'

export class MenuScene extends Phaser.Scene {
  private rain: BlockRain | null = null
  private backdrop: Backdrop | null = null
  private viewObjects: Phaser.GameObjects.GameObject[] = []
  private title: Phaser.GameObjects.Image | null = null
  private modeButtons: Button[] = []
  private selectedMode = 0
  private gamepadConnected = false
  private keyboardActive = false
  private padBinding: GamepadBinding | null = null
  private keyBinding: PlayerKeyBinding | null = null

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

    // The menu is the first thing a keyboard player meets, so it has to
    // answer the arrow keys and the enter key as well.
    this.keyBinding = bindMenuKeys(this, {
      onNavigate: (direction) => {
        this.keyboardActive = true
        this.moveSelection(direction === 'up' ? -1 : 1)
      },
      onConfirm: () => {
        this.keyboardActive = true
        this.confirmSelection()
      },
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
    centerDesignArea(this)
    this.backdrop = new Backdrop(this, { variant: 'menu' })
    this.rain = new BlockRain(this, { count: 14, alpha: 0.55 })

    this.buildTitle()

    this.addText(DESIGN_WIDTH / 2, 198, t('subtitle'), 16, {
      color: TEXT_COLORS.onSky,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.onSkyOutline,
      strokeThickness: s(4),
    })

    // The best run sits at the foot of the title screen, centred.
    this.addText(
      DESIGN_WIDTH / 2,
      480,
      t('best') + '  ' + getStorage(this).getBestScore(),
      14,
      {
        color: TEXT_COLORS.onSky,
        fontStyle: 'bold',
        stroke: TEXT_COLORS.onSkyOutline,
        strokeThickness: s(3),
      },
    )

    // The two modes stack down the middle of the screen.
    this.modeButtons = [
      this.addButton(
        t('marathon'),
        DESIGN_WIDTH / 2,
        296,
        COLORS.accentAlt,
        () => this.startGame('solo'),
        { minWidth: 200 },
      ),
      this.addButton(
        t('versus'),
        DESIGN_WIDTH / 2,
        360,
        COLORS.accent,
        () => this.startGame('versus'),
        { minWidth: 200 },
      ),
    ]
    this.syncSelection()
  }

  /**
   * Sticker title: one arcade wordmark that tilts in and pops onto the sky.
   */
  private buildTitle(): void {
    const image = this.add
      .image(s(DESIGN_WIDTH / 2), s(TITLE_CENTER_Y), TITLE_TEXTURE)
      .setOrigin(0.5)
    const scale = s(TITLE_HEIGHT) / image.height
    image.setAngle(TITLE_TILT)
    image.setScale(0)

    this.viewObjects.push(image)
    this.title = image

    this.tweens.add({
      targets: image,
      scaleX: scale,
      scaleY: scale,
      angle: 0,
      duration: 420,
      ease: 'Back.easeOut',
    })
  }

  private destroyView(): void {
    if (this.title) this.tweens.killTweensOf(this.title)
    this.title = null
    for (const object of this.viewObjects) object.destroy()
    this.viewObjects = []
    this.rain?.destroy()
    this.rain = null
    this.backdrop?.destroy()
    this.backdrop = null
    this.modeButtons = []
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
    this.syncSelection()
  }

  /** The highlight follows whichever input the player is actually using. */
  private syncSelection(): void {
    const visible = this.gamepadConnected || this.keyboardActive
    this.modeButtons[this.selectedMode]?.setHighlighted(visible)
  }

  private confirmSelection(): void {
    this.startGame(this.selectedMode === 0 ? 'solo' : 'versus')
  }

  /** A controller shows the hint and marks the selected button. */
  private onGamepadChange(): void {
    this.gamepadConnected = (this.input.gamepad?.total ?? 0) > 0
    this.syncSelection()
  }

  private cleanup(): void {
    this.events.off(RELAYOUT_EVENT, this.relayout, this)
    const gamepad = this.input.gamepad
    gamepad?.off('connected', this.onGamepadChange, this)
    gamepad?.off('disconnected', this.onGamepadChange, this)
    this.padBinding?.destroy()
    this.padBinding = null
    this.keyBinding?.destroy()
    this.keyBinding = null
    this.destroyView()
  }
}
