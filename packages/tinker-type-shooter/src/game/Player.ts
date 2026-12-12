import Phaser from 'phaser'
import { PLAYER_BOTTOM_OFFSET, PLAYER_SPRITE_SIZE } from './constants'
import { drawScale } from './sprites'
import { px, view } from '../lib/scale'
import type { Enemy } from './Enemy'
import type { World } from './World'

const TURN_RATE = 10
const SNAP_EPSILON = 0.02
const PULSE_DECAY = 8

/** The player's ship: turns toward whatever it is shooting. */
export class Player extends Phaser.GameObjects.Container {
  alive = true
  private readonly world: World
  private readonly sprite: Phaser.GameObjects.Image
  private aim = 0
  private targetAim = 0
  /** Positive right after a shot (recoil), negative after a miss (blink). */
  private pulse = 0

  constructor(scene: Phaser.Scene, world: World) {
    super(scene, view.width / 2, view.height - px(PLAYER_BOTTOM_OFFSET))
    this.world = world
    this.sprite = scene.add.image(0, 0, 'ship')
    this.sprite.setBlendMode(Phaser.BlendModes.ADD)
    this.add(this.sprite)
    this.resize()
  }

  update(dt: number): void {
    const diff = this.aim - this.targetAim
    this.aim =
      Math.abs(diff) < SNAP_EPSILON
        ? this.targetAim
        : this.aim - diff * TURN_RATE * dt
    this.sprite.rotation = this.aim

    if (this.pulse > 0) {
      this.pulse = Math.max(0, this.pulse - dt * PULSE_DECAY)
      // A shot cancels a pending miss blink, so the alpha has to be reset too.
      this.sprite
        .setScale(this.baseScale() * (1 + 0.2 * this.pulse))
        .setAlpha(1)
    } else if (this.pulse < 0) {
      this.pulse = Math.min(0, this.pulse + dt * PULSE_DECAY)
      this.sprite.setAlpha(1 + 0.5 * this.pulse)
    }
  }

  faceUp(): void {
    this.targetAim = 0
  }

  shoot(target: Enemy): void {
    this.targetAim =
      Math.atan2(target.y - this.y, target.x - this.x) + Math.PI / 2
    this.world.spawnPlasma(this.x, this.y, target)
    this.world.play('shoot')
    this.pulse = 1
  }

  miss(): void {
    this.world.play('miss')
    this.pulse = -1
  }

  explode(): void {
    this.alive = false
    this.setVisible(false)
  }

  resize(): void {
    this.setPosition(view.width / 2, view.height - px(PLAYER_BOTTOM_OFFSET))
    this.sprite.setScale(this.baseScale())
  }

  private baseScale(): number {
    return drawScale(this.sprite.texture, PLAYER_SPRITE_SIZE)
  }
}
