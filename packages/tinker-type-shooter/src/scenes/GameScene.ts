import Phaser from 'phaser'
import clamp from 'licia/clamp'
import random from 'licia/random'
import {
  COLORS,
  EMP_LIFETIME,
  GAME_OVER_INPUT_DELAY,
  SPRITE_SCALE,
  START_EMPS,
  WAVE_END_DELAY,
} from '../game/constants'
import { Effects } from '../game/Effects'
import { Enemy, type EnemyKind } from '../game/Enemy'
import { distanceTo } from '../game/geometry'
import { startMusic, stopMusic } from '../game/music'
import { Plasma } from '../game/Plasma'
import { Player } from '../game/Player'
import { Score } from '../game/Score'
import { play as playSfx, unlockAudio, type SfxName } from '../game/sfx'
import { coverScale } from '../game/sprites'
import { TargetRegistry } from '../game/TargetRegistry'
import { WaveDirector } from '../game/WaveDirector'
import type { World } from '../game/World'
import { GameOverPanel } from '../gameObjects/GameOverPanel'
import { Hud } from '../gameObjects/Hud'
import {
  replaceMenu,
  type Menu,
  type MenuItem,
  type MenuOptions,
} from '../gameObjects/Menu'
import { volumeItems } from '../gameObjects/settingsItems'
import { Starfield } from '../gameObjects/Starfield'
import { t } from 'tinker-share/lib/i18n'
import { letterFromKey } from '../lib/input'
import { px, updateView, view } from '../lib/scale'
import { bindSceneEvents } from '../lib/scene'
import { getBestScore, setBestScore } from '../lib/storage'
import { SCENE_TITLE } from './TitleScene'

export const SCENE_GAME = 'Game'

type State = 'playing' | 'paused' | 'dying' | 'over'

const STAR_SPEED = 70
const WAVE_END_STAR_BOOST = 300
/** Peak opacity of the full-screen tint that lights up the nebula on a kill. */
const FLASH_ALPHA = 0.12
/** A flash fades out within this many seconds. */
const FLASH_FADE = 0.4
const DEATH_ANIMATION_TIME = EMP_LIFETIME
const SPAWN_MARGIN = 10
const DESTROYER_MIN_DEG = 67
const DESTROYER_MAX_DEG = 90
const DESTROYER_RIGHT_BIAS_DEG = 22.5
const OPPRESSOR_SPAWN_OFFSET = 18
const PAUSE_MENU_Y = 300
const GAME_OVER_MENU_Y = 590
/** The pulse reaches across the middle of the field, never the far corners. */
const EMP_MIN_RADIUS = 390
const EMP_MAX_RADIUS = 720
const MAX_FRAME_SECONDS = 0.05

export class GameScene extends Phaser.Scene implements World {
  player!: Player

  private stars!: Starfield
  private backdrop!: Phaser.GameObjects.Image
  private flash!: Phaser.GameObjects.Rectangle
  private layer!: Phaser.GameObjects.Container
  private effects!: Effects
  private hud!: Hud
  private panel!: GameOverPanel
  private menu: Menu | null = null
  private readonly enemies: Enemy[] = []
  private readonly plasmas: Plasma[] = []
  private readonly targets = new TargetRegistry()
  private readonly waves = new WaveDirector()
  private readonly score = new Score()
  private readonly buffered: string[] = []
  private state: State = 'playing'
  private currentTarget: Enemy | null = null
  private emps = START_EMPS
  private spawnTimer = 0
  private waveEndTimer: number | null = null
  private idleTimer = 0
  private shakeAmount = 0
  private flashTimer = 0
  private dyingTimer = 0
  private overTimer = 0

  constructor() {
    super(SCENE_GAME)
  }

  get speedFactor(): number {
    return this.waves.speedFactor
  }

  create(): void {
    this.resetRun()
    updateView(this.scale.width, this.scale.height)
    this.cameras.main.setBackgroundColor(COLORS.background)

    this.backdrop = this.add.image(0, 0, 'backdrop')
    this.layoutBackdrop()
    this.stars = new Starfield(this)
    this.add.existing(this.stars)
    this.flash = this.add
      .rectangle(0, 0, view.width, view.height, COLORS.cyan, 0)
      .setOrigin(0, 0)
      .setBlendMode(Phaser.BlendModes.ADD)
    this.layer = this.add.container(0, 0)
    this.effects = new Effects(this, this.layer)
    this.player = new Player(this, this)
    this.layer.add(this.player)
    this.hud = new Hud(this, () => this.openPause())
    this.add.existing(this.hud)
    this.panel = new GameOverPanel(this)
    this.add.existing(this.panel)
    this.hud.setEmps(this.emps)

    bindSceneEvents(this, this.onKeyDown, this.onResize)

    this.waves.nextWave()
    startMusic()
  }

  /** Clears what a previous run left behind; the scene instance is reused. */
  private resetRun(): void {
    this.state = 'playing'
    this.emps = START_EMPS
    this.score.reset()
    this.enemies.length = 0
    this.plasmas.length = 0
    this.targets.clear()
    this.buffered.length = 0
    this.currentTarget = null
    // The display list destroys the old menu on shutdown, so only drop the reference.
    this.menu = null
    this.spawnTimer = 0
    this.waveEndTimer = null
    this.idleTimer = 0
    this.shakeAmount = 0
    this.flashTimer = 0
    this.dyingTimer = 0
    this.overTimer = 0
    this.waves.reset()
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, MAX_FRAME_SECONDS)
    if (this.state === 'paused') return

    const playing = this.state === 'playing'
    if (playing) {
      this.processLetters()
      this.updateWave(dt)
      this.idleTimer += dt
    }
    for (let i = this.enemies.length - 1; i >= 0; i--)
      this.enemies[i].update(dt)
    for (let i = this.plasmas.length - 1; i >= 0; i--) {
      const plasma = this.plasmas[i]
      if (!plasma.step(dt)) continue
      plasma.destroy()
      this.plasmas.splice(i, 1)
    }
    this.player.update(dt)
    this.effects.update(dt)
    this.updateBackground(dt)
    this.updateShake(dt)
    this.hud.update(dt, {
      // The bar and the idle hint belong to a live run; without this they would
      // freeze on screen behind the game over menu.
      streak: playing ? this.score.streak : 0,
      idle: playing ? this.idleTimer : 0,
      waveEnd: this.waveEndTimer,
      score: this.score.score,
      wave: this.waves.wave,
    })

    if (this.state === 'dying') {
      this.dyingTimer -= dt
      if (this.dyingTimer <= 0) this.showGameOver()
    } else if (this.state === 'over') {
      this.overTimer += dt
    }
  }

  // World

  isLetterTaken(letter: string): boolean {
    return this.targets.isTaken(letter)
  }

  registerTarget(enemy: Enemy): void {
    this.targets.register(enemy)
  }

  unregisterTarget(enemy: Enemy): void {
    this.targets.unregister(enemy)
  }

  setCurrentTarget(enemy: Enemy | null): void {
    this.currentTarget = enemy
  }

  spawnEnemy(kind: EnemyKind, x: number, y: number, angle: number): Enemy {
    const enemy = new Enemy(this, this, kind, x, y, angle)
    this.layer.add(enemy)
    this.enemies.push(enemy)
    this.targets.register(enemy)
    return enemy
  }

  removeEnemy(enemy: Enemy, silent: boolean): void {
    if (enemy.killed) return
    enemy.killed = true
    if (enemy.remainingWord.length) this.targets.unregister(enemy)
    if (this.currentTarget === enemy) this.currentTarget = null
    enemy.explode(silent)
    const index = this.enemies.indexOf(enemy)
    if (index >= 0) this.enemies.splice(index, 1)
    enemy.destroy()
  }

  spawnPlasma(x: number, y: number, target: Enemy): void {
    const plasma = new Plasma(this, x, y, target)
    this.layer.add(plasma)
    this.plasmas.push(plasma)
  }

  spawnBurst(
    x: number,
    y: number,
    puffs: number,
    sparks: number,
    spread?: number,
  ): void {
    this.effects.burst(x, y, puffs, sparks, spread)
  }

  spawnBlast(x: number, y: number): void {
    this.effects.blast(x, y)
  }

  flashBackdrop(seconds: number): void {
    this.flashTimer = Math.max(this.flashTimer, seconds)
  }

  shake(strength: number): void {
    this.shakeAmount = Math.max(strength, this.shakeAmount)
  }

  play(name: SfxName): void {
    playSfx(name)
  }

  destroyPlayer(): void {
    if (this.state !== 'playing') return
    this.state = 'dying'
    this.dyingTimer = DEATH_ANIMATION_TIME
    this.currentTarget = null
    this.buffered.length = 0
    this.player.explode()
    this.effects.blast(this.player.x, this.player.y)
    this.shake(10)
    this.play('explodePlayer')
    stopMusic(1)
  }

  // Gameplay

  private processLetters(): void {
    while (this.buffered.length) {
      const letter = this.buffered.shift() ?? ''
      if (!this.currentTarget) {
        const target = this.targets.pick(letter, this.buffered, (enemy) =>
          distanceTo(this.player, enemy),
        )
        if (target) target.target()
        else {
          this.player.miss()
          this.score.miss()
        }
      }
      this.shoot(letter)
    }
  }

  private shoot(letter: string): void {
    this.idleTimer = 0
    const target = this.currentTarget
    if (!target) return
    if (!target.isHitBy(letter)) {
      this.player.miss()
      this.score.miss()
      return
    }
    this.player.shoot(target)
    const multiplier = this.score.hit()
    if (multiplier) {
      this.hud.showMultiplier(multiplier)
      this.play(multiplier === 2 ? 'multi2' : 'multi3')
    }
    if (target.dead) this.score.kills++
  }

  private cancelTarget(): void {
    if (!this.currentTarget) return
    this.currentTarget.cancel()
    this.play('cancel')
  }

  private fireEmp(): void {
    if (this.emps <= 0) return
    this.emps--
    this.hud.setEmps(this.emps)
    this.shake(30)
    this.play('emp')
    const fieldWidth = (view.fieldRight - view.fieldLeft) / view.unit
    const radius =
      clamp(fieldWidth / 2, EMP_MIN_RADIUS, EMP_MAX_RADIUS) * view.unit
    this.effects.emp(this.player.x, this.player.y, radius, (reach, x, y) =>
      this.sweepEmp(reach, x, y),
    )
  }

  private sweepEmp(radius: number, x: number, y: number): void {
    for (const enemy of [...this.enemies]) {
      if (enemy.killed || distanceTo(enemy, { x, y }) > radius) continue
      enemy.burst(true)
      this.removeEnemy(enemy, false)
    }
  }

  private updateWave(dt: number): void {
    if (this.waves.remaining > 0) {
      this.spawnTimer += dt
      if (this.spawnTimer > this.waves.currentSpawnWait) {
        this.spawnTimer = 0
        const kind = this.waves.take()
        if (kind) this.spawnFromWave(kind)
        this.waves.currentSpawnWait = this.waves.spawnWait
      }
      return
    }
    if (this.waveEndTimer === null) {
      if (this.enemies.length === 0 && this.plasmas.length === 0) {
        this.waveEndTimer = WAVE_END_DELAY
      }
      return
    }
    this.waveEndTimer -= dt
    this.player.faceUp()
    this.idleTimer = 0
    if (this.waveEndTimer <= 0) {
      this.waveEndTimer = null
      this.waves.nextWave()
      this.play('spawn')
    }
  }

  private spawnFromWave(kind: EnemyKind): void {
    const x = random(
      view.fieldLeft + px(SPAWN_MARGIN),
      view.fieldRight - px(SPAWN_MARGIN),
    )
    const y = -px(30)
    if (kind === 'destroyer') {
      const degrees =
        random(DESTROYER_MIN_DEG, DESTROYER_MAX_DEG, true) +
        (x > view.width / 2 ? DESTROYER_RIGHT_BIAS_DEG : 0)
      this.spawnEnemy(kind, x, y, (degrees * Math.PI) / 180)
    } else if (kind === 'oppressor') {
      this.spawnEnemy(
        kind,
        x,
        y - px(OPPRESSOR_SPAWN_OFFSET * SPRITE_SCALE),
        Math.PI / 2,
      )
    } else {
      const toPlayer = Math.atan2(this.player.y - y, this.player.x - x)
      this.spawnEnemy(kind, x, y, toPlayer)
    }
    this.play('spawn')
  }

  private updateBackground(dt: number): void {
    let speed = STAR_SPEED
    if (this.waveEndTimer !== null) {
      const boost = Math.sin(this.waveEndTimer * 0.5 * Math.PI)
      speed += boost * boost * WAVE_END_STAR_BOOST
    }
    this.stars.scroll(dt, speed)
    this.flashTimer = Math.max(0, this.flashTimer - dt)
    this.flash.setAlpha(Math.min(this.flashTimer * FLASH_FADE, FLASH_ALPHA))
  }

  /** Covers the view with the nebula, cropping whatever does not fit. */
  private layoutBackdrop(): void {
    this.backdrop
      .setScale(coverScale(this.backdrop.texture))
      .setPosition(view.width / 2, view.height / 2)
  }

  private updateShake(dt: number): void {
    // Decays by 10% per 60Hz frame, like the original's per-frame division.
    this.shakeAmount /= Math.pow(1.1, dt * 60)
    if (this.shakeAmount < 0.5) this.shakeAmount = 0
    const offset = this.shakeAmount * view.unit
    this.layer.setPosition(random(0, offset, true), random(0, offset, true))
  }

  // Menus

  private showMenu(items: MenuItem[], options: MenuOptions): void {
    this.menu = replaceMenu(this, this.menu, items, options)
  }

  private openPause(): void {
    if (this.state !== 'playing') return
    this.state = 'paused'
    this.buffered.length = 0
    this.showMenu(
      [
        ...volumeItems(),
        { text: () => t('resume'), ok: () => this.closeMenu() },
        {
          text: () => t('backToTitle'),
          ok: () => this.scene.start(SCENE_TITLE),
        },
      ],
      { y: PAUSE_MENU_Y, title: () => t('pausedTitle'), dim: 0.8 },
    )
  }

  private closeMenu(): void {
    this.menu?.destroy()
    this.menu = null
    if (this.state === 'paused') this.state = 'playing'
  }

  private showGameOver(): void {
    this.state = 'over'
    this.overTimer = 0
    const isPersonalBest = this.score.score > getBestScore()
    if (isPersonalBest) setBestScore(this.score.score)
    this.panel.show({
      score: this.score.score,
      wave: this.waves.wave,
      accuracy: this.score.accuracy,
      longestStreak: this.score.longestStreak,
      isPersonalBest,
    })
    this.showMenu(
      [
        {
          text: () => t('backToTitle'),
          ok: () => this.scene.start(SCENE_TITLE),
        },
      ],
      { y: GAME_OVER_MENU_Y },
    )
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    unlockAudio()
    if (this.menu) {
      if (this.state === 'over' && this.overTimer < GAME_OVER_INPUT_DELAY)
        return
      if (event.key === 'Escape' && this.state === 'paused') {
        this.closeMenu()
        event.preventDefault()
        return
      }
      if (this.menu.handleKey(event)) event.preventDefault()
      return
    }
    if (event.key === 'Escape') {
      this.openPause()
      event.preventDefault()
      return
    }
    if (this.state !== 'playing') return
    if (event.key === 'Enter') {
      if (!event.repeat) this.fireEmp()
      event.preventDefault()
      return
    }
    if (event.key === 'Backspace') {
      this.cancelTarget()
      event.preventDefault()
      return
    }
    const letter = letterFromKey(event)
    if (letter) {
      this.buffered.push(letter)
      event.preventDefault()
    }
  }

  private onResize(): void {
    updateView(this.scale.width, this.scale.height)
    this.layoutBackdrop()
    this.stars.resize()
    this.flash.setSize(view.width, view.height)
    this.player.resize()
    for (const enemy of this.enemies) enemy.resize()
    for (const plasma of this.plasmas) plasma.resize()
    this.effects.resize()
    this.hud.layout()
    this.panel.layout()
    this.menu?.layout()
  }
}
