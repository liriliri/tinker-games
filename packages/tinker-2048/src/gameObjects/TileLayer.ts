import Phaser from 'phaser'
import type { Grid } from '../game/Grid'
import type { Tile } from '../game/Tile'
import { tilePosition } from '../lib/gridLayout'
import { TRANSITION_SPEED } from '../ui/constants'
import { createTileVisual } from '../ui/createTileVisual'

export class TileLayer {
  private layer: Phaser.GameObjects.Container

  constructor(
    private scene: Phaser.Scene,
    private tileSize: number,
  ) {
    this.layer = scene.add.container(0, 0)
    this.layer.setDepth(10)
  }

  destroy() {
    this.scene.tweens.killTweensOf(this.layer)
    this.layer.destroy(true)
  }

  render(grid: Grid) {
    this.layer.removeAll(true)
    grid.eachCell((_x, _y, tile) => {
      if (tile) this.addTile(tile)
    })
  }

  private addTile(tile: Tile) {
    const position = tile.previousPosition ?? { x: tile.x, y: tile.y }
    const { x, y } = tilePosition(position, this.tileSize)
    const half = this.tileSize / 2

    if (tile.mergedFrom) {
      tile.mergedFrom.forEach((merged) => this.addTile(merged))

      const container = createTileVisual(
        this.scene,
        tile.value,
        x + half,
        y + half,
        { size: this.tileSize, glow: true },
      )
      this.layer.add(container)
      container.setScale(0)
      this.scene.tweens.add({
        targets: container,
        scaleX: 1.2,
        scaleY: 1.2,
        duration: 100,
        delay: TRANSITION_SPEED,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          this.scene.tweens.add({
            targets: container,
            scaleX: 1,
            scaleY: 1,
            duration: 100,
            ease: 'Cubic.easeIn',
          })
        },
      })
      return
    }

    const container = createTileVisual(
      this.scene,
      tile.value,
      x + half,
      y + half,
      { size: this.tileSize, glow: true },
    )
    this.layer.add(container)

    if (tile.previousPosition) {
      const target = tilePosition({ x: tile.x, y: tile.y }, this.tileSize)
      this.scene.tweens.add({
        targets: container,
        x: target.x + half,
        y: target.y + half,
        duration: TRANSITION_SPEED,
        ease: 'Cubic.easeInOut',
      })
    } else {
      container.setScale(0)
      this.scene.tweens.add({
        targets: container,
        scaleX: 1,
        scaleY: 1,
        duration: 200,
        delay: TRANSITION_SPEED,
        ease: 'Back.easeOut',
      })
    }
  }
}
