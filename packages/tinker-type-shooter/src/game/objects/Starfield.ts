import Phaser from 'phaser'
import { view } from '../../lib/scale'

/** Slowly drifting star backdrop that fills the whole view. */
export class Starfield extends Phaser.GameObjects.TileSprite {
  constructor(scene: Phaser.Scene) {
    super(scene, 0, 0, view.width, view.height, 'stars')
    this.setOrigin(0, 0)
    this.resize()
  }

  resize(): void {
    this.setSize(view.width, view.height)
    this.setTileScale(view.unit, view.unit)
  }

  /** Scrolls the stars toward the player at a design-space speed. */
  scroll(dt: number, speed: number): void {
    this.tilePositionY -= speed * view.unit * dt
  }
}
