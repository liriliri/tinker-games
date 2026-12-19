import Phaser from 'phaser'
import clamp from 'licia/clamp'
import random from 'licia/random'
import {
  PLAYER_HALF_SIZE,
  RETICLE_END_SIZE,
  RETICLE_START_SIZE,
  SPRITE_SCALE,
} from './constants'
import { distanceTo } from './geometry'
import { drawScale } from './sprites'
import { getFontFamily } from 'tinker-share/lib/i18n'
import { px, view } from '../lib/scale'
import { pickWord } from './words'
import type { SfxName } from './sfx'
import type { World } from './World'

export type EnemyKind =
  'mine' | 'missile' | 'destroyer' | 'oppressor' | 'bullet'

interface EnemySpec {
  texture: string
  /** Sprite and collision box sizes, in the original game's pixels. */
  spriteWidth: number
  spriteHeight: number
  boxWidth: number
  boxHeight: number
  speed: number
  wordMin: number
  wordMax: number
  killParticles: number
  hitParticles: number
  explosion: SfxName | null
}

const SPECS: Record<EnemyKind, EnemySpec> = {
  mine: {
    texture: 'mine',
    spriteWidth: 32,
    spriteHeight: 32,
    boxWidth: 12,
    boxHeight: 12,
    speed: 30,
    wordMin: 3,
    wordMax: 6,
    killParticles: 20,
    hitParticles: 5,
    explosion: 'explode',
  },
  missile: {
    texture: 'missile',
    spriteWidth: 20,
    spriteHeight: 26,
    boxWidth: 8,
    boxHeight: 15,
    speed: 35,
    wordMin: 2,
    wordMax: 5,
    killParticles: 10,
    hitParticles: 2,
    explosion: 'explodeSmall',
  },
  destroyer: {
    texture: 'destroyer',
    spriteWidth: 43,
    spriteHeight: 58,
    boxWidth: 24,
    boxHeight: 34,
    speed: 20,
    wordMin: 7,
    wordMax: 10,
    killParticles: 40,
    hitParticles: 10,
    explosion: 'explodeLarge',
  },
  oppressor: {
    texture: 'oppressor',
    spriteWidth: 68,
    spriteHeight: 88,
    boxWidth: 36,
    boxHeight: 58,
    speed: 15,
    wordMin: 9,
    wordMax: 12,
    killParticles: 40,
    hitParticles: 10,
    explosion: 'explodeLarge',
  },
  bullet: {
    texture: 'bullet',
    spriteWidth: 20,
    spriteHeight: 24,
    boxWidth: 2,
    boxHeight: 2,
    speed: 50,
    wordMin: 1,
    wordMax: 1,
    killParticles: 20,
    hitParticles: 5,
    explosion: null,
  },
}

const LABEL_FONT_SIZE = 22
const LABEL_BOX_HEIGHT = 24
const TARGETED_COLOR = '#ff9a3c'
const KNOCKBACK = 20
const FRICTION = 100
const HIT_STUN = 0.3
const RETICLE_TIME = 0.5
const DESTROYER_FIRE_INTERVAL = 5
const OPPRESSOR_FIRE_INTERVAL = 7
const OPPRESSOR_BULLETS = 8
const FAN_START_DEG = 40
const FAN_SPREAD_DEG = 100
const MISSILE_STEER_START = 1
const MISSILE_STEER_END = 1.7
const MISSILE_STEER_RATE = 2
const MINE_SPIN = 2
const MIN_FIRE_DISTANCE = 100

function approach(value: number, target: number, step: number): number {
  return value < target
    ? Math.min(value + step, target)
    : Math.max(value - step, target)
}

/** A hostile ship carrying the word that has to be typed to destroy it. */
export class Enemy extends Phaser.GameObjects.Container {
  readonly kind: EnemyKind
  readonly word: string
  remainingWord: string
  /** True once the whole word is typed; the last bolt still has to land. */
  dead = false
  killed = false
  targeted = false
  angle: number

  private readonly world: World
  private readonly spec: EnemySpec
  private readonly sprite: Phaser.GameObjects.Image
  private readonly label: Phaser.GameObjects.Text
  private readonly labelBox: Phaser.GameObjects.Rectangle
  private readonly reticle: Phaser.GameObjects.Image
  private health: number
  private vx = 0
  private vy = 0
  private hitTimer = 0
  private reticleTimer = 0
  private fireTimer: number
  private age = 0

  constructor(
    scene: Phaser.Scene,
    world: World,
    kind: EnemyKind,
    x: number,
    y: number,
    angle: number,
  ) {
    super(scene, x, y)
    this.world = world
    this.kind = kind
    this.spec = SPECS[kind]
    this.angle = angle
    this.word = pickWord(this.spec.wordMin, this.spec.wordMax, (letter) =>
      world.isLetterTaken(letter),
    )
    this.remainingWord = this.word
    this.health = this.word.length
    this.fireTimer =
      kind === 'destroyer' ? DESTROYER_FIRE_INTERVAL : OPPRESSOR_FIRE_INTERVAL

    this.sprite = scene.add.image(0, 0, this.spec.texture)
    this.sprite.setBlendMode(Phaser.BlendModes.ADD)
    this.sprite.rotation = angle + Math.PI / 2
    this.reticle = scene.add.image(0, 0, 'reticle')
    this.reticle.setBlendMode(Phaser.BlendModes.ADD)
    this.reticle.setVisible(false)
    this.labelBox = scene.add.rectangle(0, 0, 1, 1, 0x000000, 0.75)
    this.label = scene.add.text(0, 0, this.word, {
      fontFamily: getFontFamily(),
      fontSize: `${Math.round(px(LABEL_FONT_SIZE))}px`,
      color: '#ffffff',
    })
    this.label.setOrigin(1, 0)
    this.add([this.sprite, this.reticle, this.labelBox, this.label])
    this.resize()
    this.refreshLabel()
  }

  get nextLetter(): string {
    return this.remainingWord.charAt(0)
  }

  get halfWidth(): number {
    return px((this.spec.boxWidth * SPRITE_SCALE) / 2)
  }

  get halfHeight(): number {
    return px((this.spec.boxHeight * SPRITE_SCALE) / 2)
  }

  /** A bolt this close to the centre counts as a hit. */
  get hitRadius(): number {
    return px(this.spec.boxHeight * SPRITE_SCALE)
  }

  isHitBy(letter: string): boolean {
    if (this.remainingWord.charAt(0) !== letter) return false
    this.remainingWord = this.remainingWord.slice(1)
    if (!this.remainingWord.length) {
      this.dead = true
      this.world.setCurrentTarget(null)
    }
    this.refreshLabel()
    return true
  }

  target(): void {
    this.targeted = true
    this.world.setCurrentTarget(this)
    this.world.unregisterTarget(this)
    this.reticleTimer = RETICLE_TIME
    this.world.play('target')
    this.refreshLabel()
  }

  cancel(): void {
    this.targeted = false
    this.world.setCurrentTarget(null)
    this.world.registerTarget(this)
    this.refreshLabel()
  }

  /** A plasma bolt has landed. */
  hit(): void {
    if (this.killed) return
    const lethal = this.health <= 1
    this.burst(lethal)
    const knockback = KNOCKBACK * view.unit
    this.vx = -Math.cos(this.angle) * knockback + random(0, knockback, true)
    this.vy = -Math.sin(this.angle) * knockback + random(0, knockback, true)
    this.hitTimer = HIT_STUN
    this.world.flashBackdrop(0.2)
    this.health--
    this.world.play('hit')
    if (this.health <= 0) this.world.removeEnemy(this, false)
  }

  burst(killed: boolean): void {
    const puffs = killed ? this.spec.killParticles : this.spec.hitParticles
    this.world.spawnBurst(this.x, this.y, puffs, puffs / 2)
  }

  /** Plays the death effects; the scene removes the entity itself. */
  explode(silent: boolean): void {
    if (silent) return
    if (this.spec.explosion) this.world.play(this.spec.explosion)
    this.world.flashBackdrop(0.3)
    this.world.spawnBurst(this.x, this.y, 0, this.spec.wordMax, 360)
    if (this.kind === 'mine') {
      this.world.shake(5)
    } else if (this.kind === 'destroyer' || this.kind === 'oppressor') {
      this.world.spawnBlast(this.x, this.y)
      this.world.shake(this.kind === 'oppressor' ? 20 : 10)
    }
  }

  update(dt: number): void {
    const { player } = this.world
    const unit = view.unit
    this.age += dt
    const toPlayer = Math.atan2(player.y - this.y, player.x - this.x)

    switch (this.kind) {
      case 'mine':
        this.angle = toPlayer
        this.sprite.rotation += MINE_SPIN * dt
        break
      case 'missile':
        // Flies straight for a second, steers for 0.7s, then commits to its heading.
        if (this.age > MISSILE_STEER_START && this.age < MISSILE_STEER_END) {
          this.angle += (toPlayer - this.angle) * dt * MISSILE_STEER_RATE
        }
        this.sprite.rotation = this.angle + Math.PI / 2
        break
      case 'destroyer':
        this.fireTimer -= dt
        if (this.fireTimer <= 0) {
          this.fireTimer = DESTROYER_FIRE_INTERVAL
          if (distanceTo(this, player) > px(MIN_FIRE_DISTANCE)) {
            this.world.spawnEnemy(
              'missile',
              this.x,
              this.y + px(5 * SPRITE_SCALE),
              this.angle,
            )
          }
        }
        break
      case 'oppressor':
        this.fireTimer -= dt
        if (this.fireTimer <= 0) {
          this.fireTimer = OPPRESSOR_FIRE_INTERVAL
          if (distanceTo(this, player) > px(MIN_FIRE_DISTANCE)) this.fireFan()
        }
        break
    }

    if (this.hitTimer > 0) {
      this.hitTimer -= dt
      const friction = FRICTION * unit * dt
      this.vx = approach(this.vx, 0, friction)
      this.vy = approach(this.vy, 0, friction)
    } else {
      const speed =
        this.spec.speed * this.world.speedFactor * view.fieldFactor * unit
      this.vx = Math.cos(this.angle) * speed
      this.vy = Math.sin(this.angle) * speed
    }
    this.x += this.vx * dt
    this.y += this.vy * dt

    if (this.isOffScreen()) {
      this.world.removeEnemy(this, true)
      return
    }
    if (player.alive && this.overlaps(player)) {
      this.world.destroyPlayer()
      this.world.removeEnemy(this, false)
      return
    }
    this.placeLabel()
    this.updateReticle(dt)
  }

  resize(): void {
    this.sprite.setScale(
      drawScale(
        this.sprite.texture,
        Math.max(this.spec.spriteWidth, this.spec.spriteHeight) * SPRITE_SCALE,
      ),
    )
    this.label.setFontSize(Math.round(px(LABEL_FONT_SIZE)))
    this.refreshLabel()
  }

  private fireFan(): void {
    const step = FAN_SPREAD_DEG / (OPPRESSOR_BULLETS - 1)
    const offset = px(21 * SPRITE_SCALE)
    for (let i = 0; i < OPPRESSOR_BULLETS; i++) {
      const angle = ((FAN_START_DEG + step * i) * Math.PI) / 180
      this.world.spawnEnemy(
        'bullet',
        this.x + Math.cos(angle) * offset,
        this.y + px(19 * SPRITE_SCALE) + Math.sin(angle) * offset,
        angle,
      )
    }
  }

  private isOffScreen(): boolean {
    const width = px(this.spec.spriteWidth * SPRITE_SCALE)
    const height = px(this.spec.spriteHeight * SPRITE_SCALE)
    return (
      this.x < -width ||
      this.x > view.width + px(10) ||
      this.y > view.height + px(10) ||
      this.y < -height - px(30)
    )
  }

  private overlaps(player: { x: number; y: number }): boolean {
    const reach = PLAYER_HALF_SIZE * view.unit
    return (
      Math.abs(this.x - player.x) < this.halfWidth + reach &&
      Math.abs(this.y - player.y) < this.halfHeight + reach
    )
  }

  private placeLabel(): void {
    if (!this.remainingWord.length) return
    // The label trails to the left of the ship and stays inside the screen.
    const width = this.label.width
    const right =
      clamp(this.x - px(6), width + px(2), view.width - px(1)) + px(2)
    const top = clamp(
      this.y + this.halfHeight - px(10),
      px(2),
      view.height - px(19),
    )
    this.label.setPosition(right - this.x, top + px(6) - this.y)
    this.labelBox.setPosition(
      right - width / 2 - this.x,
      top + px(4 + LABEL_BOX_HEIGHT / 2) - this.y,
    )
    this.labelBox.setSize(width + px(8), px(LABEL_BOX_HEIGHT))
  }

  private updateReticle(dt: number): void {
    if (this.reticleTimer <= 0) return
    this.reticleTimer -= dt
    if (this.reticleTimer <= 0) {
      this.reticle.setVisible(false)
      return
    }
    const progress = 1 - this.reticleTimer / RETICLE_TIME
    const ease = (1 - progress) * (1 - progress)
    const size =
      RETICLE_END_SIZE + (RETICLE_START_SIZE - RETICLE_END_SIZE) * ease
    this.reticle
      .setVisible(true)
      .setScale(drawScale(this.reticle.texture, size))
      .setAlpha(Math.sqrt(progress))
      .setRotation(progress * Math.PI)
  }

  private refreshLabel(): void {
    const visible = this.remainingWord.length > 0
    this.label.setVisible(visible)
    this.labelBox.setVisible(visible)
    this.label.setText(this.remainingWord)
    this.label.setColor(this.targeted ? TARGETED_COLOR : '#ffffff')
  }
}
