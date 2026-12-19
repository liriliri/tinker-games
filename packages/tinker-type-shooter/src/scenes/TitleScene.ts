import Phaser from 'phaser'
import { PLAYER_BOTTOM_OFFSET, PLAYER_SPRITE_SIZE } from '../game/constants'
import { Effects } from '../game/Effects'
import { coverScale, drawScale } from '../game/sprites'
import { startMusic } from '../game/music'
import { unlockAudio } from '../game/sfx'
import {
  replaceMenu,
  type Menu,
  type MenuItem,
  type MenuOptions,
} from '../gameObjects/Menu'
import { volumeItems } from '../gameObjects/settingsItems'
import { Starfield } from '../gameObjects/Starfield'
import { getFontFamily, t } from 'tinker-share/lib/i18n'
import { px, updateView, view } from '../lib/scale'
import { bindSceneEvents } from '../lib/scene'
import { SCENE_GAME } from './GameScene'

export const SCENE_TITLE = 'Title'

const LOGO_FONT_SIZE = 64
const LOGO_GLOW_BLUR = 24
const LOGO_Y = 150
const SHIP_Y = 400
const SHIP_TRAIL_OFFSET = 34
const MAIN_MENU_Y = 520
const SETTINGS_Y = 300
const ABOUT_Y = 380
const STAR_SPEED = 10
const TRAIL_INTERVAL = 0.05
const TRANSITION_MS = 1400

export class TitleScene extends Phaser.Scene {
  private backdrop!: Phaser.GameObjects.Image
  private stars!: Starfield
  private effects!: Effects
  private logo!: Phaser.GameObjects.Text
  private ship!: Phaser.GameObjects.Image
  private menu: Menu | null = null
  private inSubmenu = false
  private leaving = false
  private trailTimer = 0

  constructor() {
    super(SCENE_TITLE)
  }

  create(): void {
    updateView(this.scale.width, this.scale.height)
    this.leaving = false
    this.inSubmenu = false

    this.backdrop = this.add.image(0, 0, 'backdrop')
    this.stars = new Starfield(this)
    this.add.existing(this.stars)
    this.effects = new Effects(this, this.add.container(0, 0))
    this.logo = this.add.text(0, 0, t('title').toUpperCase(), {
      fontFamily: getFontFamily(),
      fontSize: `${Math.round(px(LOGO_FONT_SIZE))}px`,
      fontStyle: 'bold',
      color: '#4dfed2',
      shadow: {
        offsetX: 0,
        offsetY: 0,
        color: '#4dfed2',
        blur: LOGO_GLOW_BLUR,
        fill: true,
      },
      // The glow is drawn on the text's own canvas, so without padding it gets
      // cut off at the canvas edge and shows up as a box behind the title.
      padding: { x: LOGO_GLOW_BLUR, y: LOGO_GLOW_BLUR },
    })
    this.logo.setOrigin(0.5)
    this.ship = this.add.image(0, 0, 'ship')
    this.ship.setBlendMode(Phaser.BlendModes.ADD)

    this.showMainMenu()
    this.layout()

    bindSceneEvents(this, this.onKeyDown, this.onResize)
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.05)
    this.stars.scroll(dt, STAR_SPEED)
    this.trailTimer -= dt
    if (this.trailTimer <= 0) {
      this.trailTimer = TRAIL_INTERVAL
      this.effects.trail(this.ship.x, this.ship.y + px(SHIP_TRAIL_OFFSET))
    }
    this.effects.update(dt)
  }

  private layout(): void {
    // The nebula covers the view, cropping whatever does not fit.
    this.backdrop
      .setScale(coverScale(this.backdrop.texture))
      .setPosition(view.width / 2, view.height / 2)
    this.stars.resize()
    this.logo
      .setPosition(view.width / 2, px(LOGO_Y))
      .setFontSize(Math.round(px(LOGO_FONT_SIZE)))
    this.ship.setScale(drawScale(this.ship.texture, PLAYER_SPRITE_SIZE))
    if (!this.leaving) this.ship.setPosition(view.width / 2, px(SHIP_Y))
    this.menu?.layout()
  }

  private showMenu(items: MenuItem[], options: MenuOptions): void {
    this.menu = replaceMenu(this, this.menu, items, options)
  }

  private showMainMenu(): void {
    this.inSubmenu = false
    this.showMenu(
      [
        { text: () => t('newGame'), ok: () => this.startGame() },
        { text: () => t('settings'), ok: () => this.showSettings() },
        { text: () => t('about'), ok: () => this.showAbout() },
      ],
      { y: MAIN_MENU_Y },
    )
  }

  private showSettings(): void {
    this.inSubmenu = true
    this.showMenu(
      [
        ...volumeItems(),
        { text: () => t('back'), ok: () => this.showMainMenu() },
      ],
      { y: SETTINGS_Y, title: () => t('settingsTitle'), dim: 0.8 },
    )
  }

  private showAbout(): void {
    this.inSubmenu = true
    this.showMenu([{ text: () => t('back'), ok: () => this.showMainMenu() }], {
      y: ABOUT_Y,
      title: () => t('about'),
      body: () => t('credits'),
      dim: 0.8,
    })
  }

  private startGame(): void {
    if (this.leaving) return
    this.leaving = true
    this.menu?.destroy()
    this.menu = null
    startMusic()
    this.tweens.add({
      targets: this.logo,
      y: this.logo.y - px(700),
      alpha: 0,
      duration: TRANSITION_MS,
      ease: 'Cubic.easeIn',
    })
    this.tweens.add({
      targets: this.ship,
      y: view.height - px(PLAYER_BOTTOM_OFFSET),
      duration: TRANSITION_MS,
      ease: 'Back.easeInOut',
      onComplete: () => this.scene.start(SCENE_GAME),
    })
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    unlockAudio()
    if (this.leaving) return
    if (event.key === 'Escape' && this.inSubmenu) {
      this.showMainMenu()
      event.preventDefault()
      return
    }
    if (this.menu?.handleKey(event)) event.preventDefault()
  }

  private onResize(): void {
    updateView(this.scale.width, this.scale.height)
    this.layout()
    this.effects.resize()
  }
}
