import Phaser from 'phaser'
import clamp from 'licia/clamp'
import { Backdrop } from '../gameObjects/Backdrop'
import { Effects } from '../gameObjects/Effects'
import { FieldView } from '../gameObjects/FieldView'
import { GameOverlay } from '../gameObjects/GameOverlay'
import { HudPanel } from '../gameObjects/HudPanel'
import {
  GameEngine,
  type BonusKey,
  type LevelSummary,
} from '../game/GameEngine'
import {
  CATCHER_Y,
  FIELD_BOTTOM,
  FIELD_TOP,
  PADDLE_SPEED,
  PADDLE_SPEED_FACTOR,
  PADDLE_Y,
  type PowerUpKind,
} from '../game/constants'
import type { Brick } from '../game/Brick'
import { DESIGN_WIDTH } from '../lib/layout'
import {
  pauseBgm,
  playSound,
  setSoundEnabled,
  startBgm,
  stopBgm,
} from '../lib/audio'
import { t } from 'tinker-share/lib/i18n'
import { bindControls, type ControlBinding } from '../lib/input'
import { getStorage } from '../lib/storage'
import { RELAYOUT_EVENT, centerDesignArea, s, toDesignX } from '../lib/scale'
import { formatPoints } from '../lib/util'
import { guardianName } from '../game/Guardian'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { addSharpText } from '../ui/sharpText'
import { SCENE_MENU } from './MenuScene'

export const SCENE_GAME = 'Game'

export interface GameStart {
  stage: number
}

/** The call-outs sit on the middle of the field, clear of the paddle. */
const BANNER_Y = (FIELD_TOP + FIELD_BOTTOM) / 2
const BANNER_SUB_Y = BANNER_Y + 36
const TOAST_Y = PADDLE_Y - 68
const HINT_Y = PADDLE_Y - 34

export class GameScene extends Phaser.Scene {
  private engine: GameEngine | null = null
  private start: GameStart = { stage: 1 }
  private backdrop: Backdrop | null = null
  private field: FieldView | null = null
  private effects: Effects | null = null
  private hud: HudPanel | null = null
  private overlay: GameOverlay | null = null
  private banner: Phaser.GameObjects.Text | null = null
  private bannerSub: Phaser.GameObjects.Text | null = null
  private toastText: Phaser.GameObjects.Text | null = null
  private hint: Phaser.GameObjects.Text | null = null
  private paused = false
  private finished = false
  private pointerStart: { x: number; y: number } | null = null
  private shownLevel = 0
  private controls: ControlBinding | null = null

  constructor() {
    super(SCENE_GAME)
  }

  init(data: Partial<GameStart>): void {
    this.start = { stage: data.stage ?? 1 }
  }

  create(): void {
    this.paused = false
    this.finished = false
    this.pointerStart = null
    this.overlay?.clear()
    this.cameras.main.setBackgroundColor(COLORS.background)
    setSoundEnabled(getStorage(this).getSoundEnabled())
    startBgm()

    this.engine = new GameEngine({
      level: this.start.stage,
      events: {
        onBrickHit: (brick) => {
          this.field?.flashBrick(brick)
          playSound('hit', 0.4)
        },
        onBrickBreak: (brick) => this.handleBrickBreak(brick),
        onExplosion: (x, y) => {
          this.effects?.ring(x, y, COLORS.bomb, 76)
          this.effects?.sparks(x, y, COLORS.highlight, 12)
          this.cameras.main.shake(140, 0.008)
          playSound('break', 1, 0.6)
        },
        onWallHit: () => playSound('bounce', 0.3),
        onPaddleHit: () => playSound('bounce', 0.55),
        onLaunch: () => playSound('split', 0.5, 1.3),
        onPowerUpCaught: (kind) => {
          playSound('powerup', 0.8)
          this.toast(this.powerUpLabel(kind), TEXT_COLORS.accentAlt)
        },
        onLifeLost: () => playSound('life', 0.9),
        onExtraLife: () => this.toast(t('extraLife'), TEXT_COLORS.highlight),
        onLevelClear: (summary) => this.handleLevelClear(summary),
        onSecretEnter: () => {
          playSound('levelup', 0.9, 1.2)
          this.showBanner(t('secretStage'), TEXT_COLORS.highlight, 1500)
        },
        onCritterKilled: (critter) => {
          this.effects?.sparks(critter.x, critter.y, COLORS.brick[5], 10)
          this.effects?.ring(critter.x, critter.y, COLORS.brick[5], 40)
          playSound('hit', 0.6, 0.7)
        },
        onLaserFired: () => playSound('hit', 0.3, 1.8),
        onCatcherSave: (x) => {
          this.effects?.ring(x, CATCHER_Y, COLORS.success, 36)
          playSound('bounce', 0.7, 0.8)
        },
        onGuardianHit: (guardian) => {
          this.effects?.sparks(guardian.x, guardian.y, COLORS.highlight, 8)
          this.cameras.main.shake(90, 0.004)
          playSound('hit', 0.8, 0.5)
        },
        onGuardianDefeated: (guardian) => {
          this.effects?.ring(guardian.x, guardian.y, COLORS.highlight, 150)
          this.effects?.shards(guardian.x, guardian.y, COLORS.danger, 26, 260)
          this.cameras.main.shake(420, 0.014)
          playSound('break', 1, 0.45)
        },
        onPaddleShatter: () => {
          this.cameras.main.shake(200, 0.01)
          playSound('life', 0.7, 1.4)
          this.toast(t('shattered'), TEXT_COLORS.danger)
        },
        onGameOver: (won) => this.handleGameOver(won),
      },
    })

    this.shownLevel = this.engine.level
    this.buildView()
    this.bindInput()
    this.showStageIntro()

    this.events.on(RELAYOUT_EVENT, this.relayout, this)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this)
  }

  update(_time: number, delta: number): void {
    this.backdrop?.update(delta)
    const engine = this.engine
    if (!engine) return

    const dt = clamp(delta / 1000, 0, 0.05)
    const running = !this.paused && !this.finished

    if (running) {
      const direction = this.controls?.direction ?? 0
      if (direction !== 0) {
        const speed = PADDLE_SPEED * PADDLE_SPEED_FACTOR
        engine.movePaddleBy(direction * speed * dt)
      }
      engine.update(dt)
      this.field?.update(dt)
      this.effects?.update(dt)
    }

    this.field?.render(engine)
    this.effects?.render()

    const guardian = engine.guardian
    this.hud?.update({
      level: engine.level,
      world: engine.level > 100 ? 2 : 1,
      score: engine.score,
      // The stored best only moves when a run ends, so the live score wins.
      best: Math.max(getStorage(this).getBestScore(), engine.score),
      lives: engine.lives,
      multiplier: engine.multiplier,
      multiplierTime: engine.multiplierTime,
      mode: engine.paddle.mode,
      shattered: engine.paddle.shattered > 0,
      blaster: engine.blaster,
      catcher: engine.catcher,
      speedMod: engine.speedMod,
      guardian:
        guardian && guardian.alive
          ? {
              name: t('guardian') + ' · ' + guardianName(guardian.tier),
              hp: guardian.hp,
              maxHp: guardian.maxHp,
            }
          : null,
    })

    const waiting = engine.balls.some((ball) => ball.attached)
    this.hint?.setVisible(waiting && running)
    if (waiting)
      this.hint?.setAlpha(0.55 + 0.45 * Math.sin(this.time.now / 180))

    if (engine.level !== this.shownLevel) {
      this.shownLevel = engine.level
      if (!engine.secret) this.showStageIntro()
    }
  }

  private buildView(): void {
    this.destroyView()
    centerDesignArea(this)
    this.backdrop = new Backdrop(this, { variant: 'game' })
    this.field = new FieldView(this)
    this.effects = new Effects(this)

    this.hud = new HudPanel(this)
    this.hud.setLabels({
      stage: t('stage'),
      world1: t('world1'),
      world2: t('world2'),
      score: t('score'),
      best: t('best'),
      lives: t('lives'),
      powerUps: t('helpPowerUps'),
      controls: t('controls'),
    })

    this.overlay = new GameOverlay(this)

    this.banner = addSharpText(this, s(DESIGN_WIDTH / 2), s(BANNER_Y), '', 30, {
      color: TEXT_COLORS.onBoard,
      fontStyle: 'bold',
      stroke: TEXT_COLORS.outline,
      strokeThickness: s(7),
    })
      .setOrigin(0.5)
      .setAlpha(0)

    this.bannerSub = addSharpText(
      this,
      s(DESIGN_WIDTH / 2),
      s(BANNER_SUB_Y),
      '',
      13,
      {
        color: TEXT_COLORS.onBoard,
        fontStyle: 'bold',
        align: 'center',
        stroke: TEXT_COLORS.outline,
        strokeThickness: s(4),
        lineSpacing: s(4),
      },
    )
      .setOrigin(0.5, 0)
      .setAlpha(0)

    this.toastText = addSharpText(
      this,
      s(DESIGN_WIDTH / 2),
      s(TOAST_Y),
      '',
      15,
      {
        color: TEXT_COLORS.accentAlt,
        fontStyle: 'bold',
        stroke: TEXT_COLORS.outline,
        strokeThickness: s(5),
      },
    )
      .setOrigin(0.5)
      .setAlpha(0)

    this.hint = addSharpText(
      this,
      s(DESIGN_WIDTH / 2),
      s(HINT_Y),
      t('launch'),
      12,
      {
        color: TEXT_COLORS.mutedText,
        fontStyle: 'bold',
      },
    )
      .setOrigin(0.5)
      .setVisible(false)

    if (this.engine) {
      this.field.render(this.engine)
      this.effects.render()
    }
  }

  private bindInput(): void {
    this.controls = bindControls(this, {
      onAction: () => this.act(),
      onPause: () => this.togglePause(),
    })

    // The paddle follows the pointer. A mouse steers without a button held,
    // a finger has to touch the screen, and a tap is the action button.
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.paused || this.finished) return
      this.pointerStart = { x: pointer.x, y: pointer.y }
      this.engine?.movePaddleTo(toDesignX(pointer.x))
    })

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.paused || this.finished) return
      if (pointer.wasTouch && !pointer.isDown) return
      this.engine?.movePaddleTo(toDesignX(pointer.x))
    })

    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      const start = this.pointerStart
      this.pointerStart = null
      if (!start || this.paused || this.finished) return
      if (Math.hypot(pointer.x - start.x, pointer.y - start.y) < 24) this.act()
    })
  }

  private act(): void {
    if (this.paused || this.finished) return
    this.engine?.action()
  }

  private handleBrickBreak(brick: Brick): void {
    const color = this.field?.brickColor(brick) ?? COLORS.brick[0]
    this.field?.flashBrick(brick)
    this.effects?.shards(
      brick.x,
      brick.y,
      color,
      brick.kind === 'gold' ? 14 : 7,
    )
    if (brick.kind === 'gold' || brick.kind === 'secret') {
      this.effects?.sparks(brick.x, brick.y, COLORS.highlight, 10)
    }
    if (brick.kind !== 'bomb') playSound('break', 0.7)
  }

  private handleLevelClear(summary: LevelSummary): void {
    if (summary.secret) {
      playSound('levelup', 0.8)
      return
    }

    playSound('levelup', 0.9)
    if (summary.level % 10 === 0) {
      getStorage(this).setUnlockedStage(summary.level + 1)
    }

    const lines = summary.bonuses.map(
      (bonus) =>
        this.bonusLabel(bonus.key) + '  +' + formatPoints(bonus.points),
    )
    this.showBanner(
      t('levelClear'),
      TEXT_COLORS.highlight,
      lines.length > 3 ? 2000 : 1500,
      lines.join('\n'),
    )
  }

  private bonusLabel(key: BonusKey): string {
    switch (key) {
      case 'survivor':
        return t('bonusSurvivor')
      case 'completion':
        return t('bonusCompletion')
      case 'oneMinute':
        return t('bonusOneMinute')
      case 'twoMinute':
        return t('bonusTwoMinute')
      case 'guardian':
        return t('bonusGuardian')
    }
  }

  private powerUpLabel(kind: PowerUpKind): string {
    switch (kind) {
      case 'divide':
        return t('powerDivide')
      case 'eight':
        return t('powerEight')
      case 'blaster':
        return t('powerBlaster')
      case 'slow':
        return t('powerSlow')
      case 'fast':
        return t('powerFast')
      case 'attach':
        return t('powerAttach')
      case 'twin':
        return t('powerTwin')
      case 'mini':
        return t('powerMini')
      case 'grow':
        return t('powerGrow')
      case 'laser':
        return t('powerLaser')
      case 'phantom':
        return t('powerPhantom')
      case 'catcher':
        return t('powerCatcher')
      case 'life':
        return t('powerLife')
      case 'flash':
        return t('powerFlash')
      case 'x2':
        return t('powerX2')
      case 'x3':
        return t('powerX3')
    }
  }

  private showStageIntro(): void {
    const level = this.engine?.level ?? 1
    this.showBanner(
      t('stage') + ' ' + level,
      TEXT_COLORS.onBoard,
      1100,
      level > 100 ? t('world2') : t('world1'),
    )
  }

  /** A short call-out in the middle of the field. */
  private showBanner(
    title: string,
    color: string,
    duration: number,
    sub = '',
  ): void {
    const banner = this.banner
    const bannerSub = this.bannerSub
    if (!banner || !bannerSub) return

    this.tweens.killTweensOf(banner)
    this.tweens.killTweensOf(bannerSub)

    banner.setText(title).setColor(color).setAlpha(1).setScale(0.6)
    bannerSub.setText(sub).setAlpha(sub ? 1 : 0)

    this.tweens.add({
      targets: banner,
      scaleX: 1,
      scaleY: 1,
      duration: 200,
      ease: 'Back.easeOut',
    })
    this.tweens.add({
      targets: banner,
      alpha: 0,
      delay: duration,
      duration: 260,
    })
    this.tweens.add({
      targets: bannerSub,
      alpha: 0,
      delay: duration,
      duration: 260,
    })
  }

  /** A small line that drifts up from the paddle when something happens. */
  private toast(message: string, color: string): void {
    const toast = this.toastText
    if (!toast) return

    this.tweens.killTweensOf(toast)
    toast.setText(message).setColor(color).setAlpha(1).setY(s(TOAST_Y))
    this.tweens.add({
      targets: toast,
      y: s(TOAST_Y - 34),
      alpha: 0,
      duration: 900,
      ease: 'Cubic.easeOut',
    })
  }

  private handleGameOver(won: boolean): void {
    if (this.finished) return
    this.finished = true
    stopBgm()
    if (!won) playSound('gameover', 0.9)

    const storage = getStorage(this)
    const engine = this.engine
    if (!engine) return

    const isBest = engine.score > storage.getBestScore()
    storage.setBestScore(engine.score)

    this.overlay?.show({
      title: won ? t('youWin') : t('gameOver'),
      titleColor: won ? TEXT_COLORS.highlight : TEXT_COLORS.danger,
      subtitle: isBest ? t('newBest') : undefined,
      rows: [
        { label: t('score'), value: formatPoints(engine.score) },
        { label: t('best'), value: formatPoints(storage.getBestScore()) },
        { label: t('stage'), value: String(engine.level) },
      ],
      buttons: won
        ? [
            {
              label: t('menu'),
              color: COLORS.accent,
              onClick: () => this.scene.start(SCENE_MENU),
            },
          ]
        : [
            {
              // The classic lets a lost run pick up at the same stage with
              // the score wiped and three fresh lives.
              label: t('continue'),
              color: COLORS.accent,
              onClick: () => this.scene.restart({ stage: engine.level }),
            },
            {
              label: t('menu'),
              color: COLORS.panelLight,
              onClick: () => this.scene.start(SCENE_MENU),
            },
          ],
    })
  }

  private togglePause(): void {
    if (this.finished) return
    this.paused = !this.paused

    if (!this.paused) {
      this.overlay?.clear()
      startBgm()
      return
    }

    pauseBgm()
    this.overlay?.show({
      title: t('pause'),
      buttons: [
        {
          label: t('resume'),
          color: COLORS.accent,
          onClick: () => this.togglePause(),
        },
        {
          label: t('menu'),
          color: COLORS.panelLight,
          onClick: () => this.scene.start(SCENE_MENU),
        },
      ],
    })
  }

  /** The render scale changed, so every drawn element has to be rebuilt. */
  private relayout(): void {
    this.buildView()
  }

  private destroyView(): void {
    this.banner?.destroy()
    this.banner = null
    this.bannerSub?.destroy()
    this.bannerSub = null
    this.toastText?.destroy()
    this.toastText = null
    this.hint?.destroy()
    this.hint = null
    this.overlay?.destroy()
    this.overlay = null
    this.hud?.destroy()
    this.hud = null
    this.effects?.destroy()
    this.effects = null
    this.field?.destroy()
    this.field = null
    this.backdrop?.destroy()
    this.backdrop = null
  }

  private cleanup(): void {
    this.events.off(RELAYOUT_EVENT, this.relayout, this)
    stopBgm()
    this.controls?.destroy()
    this.controls = null
    this.destroyView()
  }
}
