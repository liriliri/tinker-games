import Phaser from 'phaser'
import { Backdrop } from '../objects/Backdrop'
import { GameOverlay } from '../objects/GameOverlay'
import { LEVEL_COUNT } from '../constants'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../../lib/layout'
import { RELAYOUT_EVENT, centerDesignArea, s } from '../../lib/scale'
import { DEV_MODE } from '../../lib/dev'
import { getStorage } from '../../lib/storage'
import { setSoundEnabled } from '../../lib/audio'
import { t } from 'tinker-share/lib/i18n'
import {
  bindControls,
  createKeyPressGuard,
  type ControlBinding,
} from '../../lib/input'
import { formatPoints } from '../../lib/util'
import { COLORS, TEXT_COLORS } from '../../ui/constants'
import { createButton, type Button } from '../../ui/createButton'
import { createPanel } from '../../ui/createPanel'
import { addSceneText } from '../../ui/sharpText'
import { SCENE_GAME } from './GameScene'

export const SCENE_MENU = 'Menu'

/** The title screen carries the logo and the start button, nothing else. */
type Screen = 'main' | 'settings'

const LOGO_SIZE = 96
/** A long title shrinks to this width instead of running off the screen. */
const LOGO_MAX_WIDTH = 760
const SETTINGS_WIDTH = 470
const SETTINGS_HEIGHT = 380
const SETTINGS_PADDING = 22

/** The first stage of every block of ten the player has reached. */
function reachedCheckpoints(unlocked: number): number[] {
  const stages: number[] = []
  for (let stage = 1; stage <= Math.min(unlocked, LEVEL_COUNT); stage += 10) {
    stages.push(stage)
  }
  return stages
}

/** Every stage, so a dev can open one directly. */
function everyStage(): number[] {
  return Array.from({ length: LEVEL_COUNT }, (_, index) => index + 1)
}

type HelpPage = 'bricks' | 'powerups'

export class MenuScene extends Phaser.Scene {
  private backdrop: Backdrop | null = null
  private overlay: GameOverlay | null = null
  private viewObjects: Phaser.GameObjects.GameObject[] = []
  private stageText: Phaser.GameObjects.Text | null = null
  private worldText: Phaser.GameObjects.Text | null = null
  private soundButton: Button | null = null
  private checkpoints: number[] = [1]
  private stageIndex = 0
  private screen: Screen = 'main'
  private controls: ControlBinding | null = null
  private readonly isFirstPress = createKeyPressGuard()

  constructor() {
    super(SCENE_MENU)
  }

  create(): void {
    this.cameras.main.setBackgroundColor(COLORS.background)

    const storage = getStorage(this)
    setSoundEnabled(storage.getSoundEnabled())

    // A new game may start at the first stage of any block of ten that has
    // been reached, the way the classic let you pick up where you left off.
    // A dev build offers every stage instead.
    const reached = reachedCheckpoints(storage.getUnlockedStage())
    this.checkpoints = DEV_MODE ? everyStage() : reached
    this.stageIndex = DEV_MODE
      ? Math.max(0, reached[reached.length - 1] - 1)
      : reached.length - 1

    this.buildView()

    const onAction = () => {
      if (this.screen === 'main') this.startGame()
    }
    const onBack = () => {
      if (this.screen === 'settings') this.closeSettings()
    }
    this.controls = bindControls(this, { onAction, onPause: onBack })
    this.input.keyboard?.on('keydown', this.onKeyDown, this)

    this.events.on(RELAYOUT_EVENT, this.relayout, this)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this)
  }

  update(_time: number, delta: number): void {
    this.backdrop?.update(delta)
  }

  private buildView(): void {
    this.destroyView()
    centerDesignArea(this)
    this.backdrop = new Backdrop(this, { variant: 'menu' })

    if (this.screen === 'settings') this.buildSettings()
    else this.buildMain()

    this.overlay = new GameOverlay(this)
    this.refreshSelectors()
  }

  /** The title screen: a neon logo, the start button and a way into the settings. */
  private buildMain(): void {
    const centerX = DESIGN_WIDTH / 2

    // A wide coloured halo behind crisp white type makes the logo glow.
    const halo = this.addText(centerX, 246, t('title'), LOGO_SIZE, {
      color: TEXT_COLORS.accent,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.accent,
      strokeThickness: s(24),
    }).setAlpha(0.32)
    const face = this.addText(centerX, 246, t('title'), LOGO_SIZE, {
      color: TEXT_COLORS.onSky,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.onSkyOutline,
      strokeThickness: s(10),
    })
    const widest = s(LOGO_MAX_WIDTH)
    if (face.width > widest) {
      const size = Math.floor(LOGO_SIZE * (widest / face.width))
      face.setFontSize(s(size))
      halo.setFontSize(s(size))
    }

    this.drawDecor(centerX, 322)
    this.addText(centerX, 374, t('subtitle'), 16, {
      color: TEXT_COLORS.onSky,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.onSkyOutline,
      strokeThickness: s(4),
    })

    this.viewObjects.push(
      createButton(this, {
        label: t('play'),
        x: centerX,
        y: 520,
        minWidth: 340,
        height: 80,
        fontSize: 28,
        color: COLORS.accent,
        onClick: () => this.startGame(),
      }).container,
      createButton(this, {
        label: t('settings'),
        x: centerX,
        y: 704,
        minWidth: 150,
        height: 44,
        fontSize: 15,
        color: COLORS.panelLight,
        quiet: true,
        onClick: () => this.openSettings(),
      }).container,
    )
  }

  /** Everything the title screen leaves out: stage, sound and help. */
  private buildSettings(): void {
    const centerX = DESIGN_WIDTH / 2
    const storage = getStorage(this)
    const panelX = centerX - SETTINGS_WIDTH / 2
    const panelY = (DESIGN_HEIGHT - SETTINGS_HEIGHT) / 2
    const inner = SETTINGS_WIDTH - SETTINGS_PADDING * 2

    this.viewObjects.push(
      createPanel(this, panelX, panelY, SETTINGS_WIDTH, SETTINGS_HEIGHT, {
        border: COLORS.panelLight,
      }),
    )

    let y = panelY + 46
    this.addText(centerX, y, t('settings'), 28, {
      color: TEXT_COLORS.highlight,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.outline,
      strokeThickness: s(5),
    })

    y += 50
    this.addText(centerX, y, t('startStage'), 12, {
      color: TEXT_COLORS.mutedText,
      fontStyle: 'bold',
    })

    y += 44
    this.viewObjects.push(
      createButton(this, {
        label: '\u2039',
        x: centerX - 124,
        y,
        minWidth: 54,
        height: 48,
        fontSize: 22,
        color: COLORS.panelLight,
        quiet: true,
        onClick: () => this.shiftStage(-1),
      }).container,
      createButton(this, {
        label: '\u203A',
        x: centerX + 124,
        y,
        minWidth: 54,
        height: 48,
        fontSize: 22,
        color: COLORS.panelLight,
        quiet: true,
        onClick: () => this.shiftStage(1),
      }).container,
    )
    this.stageText = this.addText(centerX, y - 6, '', 32, {
      color: TEXT_COLORS.text,
      fontStyle: 'bold',
    })
    this.worldText = this.addText(centerX, y + 24, '', 11, {
      color: TEXT_COLORS.accentAlt,
      fontStyle: 'bold',
    })

    y += 78
    const half = (inner - 12) / 2
    this.soundButton = createButton(this, {
      label: storage.getSoundEnabled() ? t('soundOn') : t('soundOff'),
      x: centerX - half / 2 - 6,
      y,
      minWidth: half,
      height: 48,
      fontSize: 14,
      color: COLORS.panelLight,
      quiet: true,
      onClick: () => this.toggleSound(),
    })
    this.viewObjects.push(
      this.soundButton.container,
      createButton(this, {
        label: t('help'),
        x: centerX + half / 2 + 6,
        y,
        minWidth: half,
        height: 48,
        fontSize: 14,
        color: COLORS.panelLight,
        quiet: true,
        onClick: () => this.showHelp('bricks'),
      }).container,
    )

    y += 52
    this.addText(
      centerX,
      y,
      t('best') + '  ' + formatPoints(storage.getBestScore()),
      16,
      { color: TEXT_COLORS.highlight, fontStyle: 'bold' },
    )

    y += 48
    this.viewObjects.push(
      createButton(this, {
        label: t('back'),
        x: centerX,
        y,
        minWidth: 220,
        height: 52,
        fontSize: 18,
        color: COLORS.accent,
        onClick: () => this.closeSettings(),
      }).container,
    )

    this.addText(centerX, panelY + SETTINGS_HEIGHT + 30, t('controls'), 11, {
      color: TEXT_COLORS.onSky,
      stroke: TEXT_COLORS.onSkyOutline,
      strokeThickness: s(3),
    })
  }

  /** A strip of rainbow bricks under the logo, as a taste of the field. */
  private drawDecor(centerX: number, y: number): void {
    const gfx = this.add.graphics()
    const width = 42
    const gap = 4
    const total = COLORS.brick.length * width + (COLORS.brick.length - 1) * gap
    const left = centerX - total / 2

    COLORS.brick.forEach((color, index) => {
      const x = s(left + index * (width + gap))
      const top = s(y)
      gfx.fillStyle(color, 0.25)
      gfx.fillRoundedRect(x - s(3), top - s(3), s(width + 6), s(28), s(8))
      gfx.fillStyle(color, 1)
      gfx.fillRoundedRect(x, top, s(width), s(22), s(5))
      gfx.fillStyle(0xffffff, 0.3)
      gfx.fillRoundedRect(x + s(3), top + s(3), s(width - 6), s(7), s(3))
    })
    this.viewObjects.push(gfx)
  }

  private addText(
    x: number,
    y: number,
    content: string,
    size: number,
    style: Phaser.Types.GameObjects.Text.TextStyle,
  ): Phaser.GameObjects.Text {
    return addSceneText(this, this.viewObjects, x, y, content, size, style)
  }

  private refreshSelectors(): void {
    const stage = this.checkpoints[this.stageIndex]
    this.stageText?.setText(t('stage') + ' ' + stage)
    this.worldText?.setText(stage > 100 ? t('world2') : t('world1'))
  }

  private openSettings(): void {
    this.screen = 'settings'
    this.buildView()
  }

  private closeSettings(): void {
    this.screen = 'main'
    this.buildView()
  }

  private shiftStage(step: number): void {
    const next = this.stageIndex + step
    if (next < 0 || next >= this.checkpoints.length) return
    this.stageIndex = next
    this.refreshSelectors()
  }

  /**
   * Arrow keys walk the stage list. A dev build holds every stage, so Shift
   * jumps ten at a time to reach a far one without a long click.
   */
  private onKeyDown(event: KeyboardEvent): void {
    if (event.repeat || !this.isFirstPress(event)) return
    if (this.screen !== 'settings' || this.overlay?.visible) return
    const step = DEV_MODE && event.shiftKey ? 10 : 1
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      event.preventDefault()
      this.shiftStage(-step)
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      event.preventDefault()
      this.shiftStage(step)
    }
  }

  private toggleSound(): void {
    const storage = getStorage(this)
    const enabled = !storage.getSoundEnabled()
    storage.setSoundEnabled(enabled)
    setSoundEnabled(enabled)
    this.soundButton?.setLabel(enabled ? t('soundOn') : t('soundOff'))
  }

  private showHelp(page: HelpPage): void {
    this.overlay?.show({
      title: page === 'bricks' ? t('helpBricks') : t('helpPowerUps'),
      text: page === 'bricks' ? t('helpBricksText') : t('helpPowerUpsText'),
      inline: true,
      buttons: [
        {
          label: t('helpBricks'),
          color: page === 'bricks' ? COLORS.accent : COLORS.panelLight,
          onClick: () => this.showHelp('bricks'),
        },
        {
          label: t('helpPowerUps'),
          color: page === 'powerups' ? COLORS.accent : COLORS.panelLight,
          onClick: () => this.showHelp('powerups'),
        },
        {
          label: t('back'),
          color: COLORS.panelLight,
          onClick: () => this.overlay?.clear(),
        },
      ],
    })
  }

  private startGame(): void {
    if (this.overlay?.visible || this.screen !== 'main') return
    this.scene.start(SCENE_GAME, {
      stage: this.checkpoints[this.stageIndex],
    })
  }

  /** The render scale changed, so every drawn element has to be rebuilt. */
  private relayout(): void {
    this.buildView()
  }

  private destroyView(): void {
    for (const object of this.viewObjects) object.destroy()
    this.viewObjects = []
    this.stageText = null
    this.worldText = null
    this.soundButton = null
    this.overlay?.destroy()
    this.overlay = null
    this.backdrop?.destroy()
    this.backdrop = null
  }

  private cleanup(): void {
    this.events.off(RELAYOUT_EVENT, this.relayout, this)
    this.input.keyboard?.off('keydown', this.onKeyDown, this)
    this.controls?.destroy()
    this.controls = null
    this.destroyView()
  }
}
