import Phaser from 'phaser'
import { PLASMA_SIZE, PLASMA_SPEED } from './constants'
import { distanceTo } from './geometry'
import { drawScale } from './sprites'
import { view } from '../lib/scale'
import type { Enemy } from './Enemy'

/** A homing bolt fired at a locked target. */
export class Plasma extends Phaser.GameObjects.Image {
  private readonly target: Enemy
  private lastDistance = Number.POSITIVE_INFINITY

  constructor(scene: Phaser.Scene, x: number, y: number, target: Enemy) {
    super(scene, x, y, 'plasma')
    this.target = target
    this.setBlendMode(Phaser.BlendModes.ADD)
    this.resize()
  }

  /** Advances the bolt; returns true once it has reached or lost its target. */
  step(dt: number): boolean {
    if (this.target.killed) return true
    const dx = this.target.x - this.x
    const dy = this.target.y - this.y
    const gap = distanceTo(this, this.target)
    if (gap > this.lastDistance || gap < this.target.hitRadius) {
      this.target.hit()
      return true
    }
    const angle = Math.atan2(dy, dx)
    const travel = Math.min(PLASMA_SPEED * view.unit * dt, gap)
    this.rotation = angle + Math.PI / 2
    this.x += Math.cos(angle) * travel
    this.y += Math.sin(angle) * travel
    this.lastDistance = gap
    return false
  }

  resize(): void {
    this.setScale(drawScale(this.texture, PLASMA_SIZE))
  }
}
