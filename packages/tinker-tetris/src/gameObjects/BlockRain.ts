import Phaser from 'phaser'
import { PIECES } from '../game/tetromino'
import { getVisibleDesignArea } from '../lib/scale'
import { drawBlock } from './block'

interface FallingBlock {
  gfx: Phaser.GameObjects.Graphics
  x: number
  y: number
  speed: number
  size: number
  color: number
}

interface BlockRainOptions {
  count?: number
  alpha?: number
}

/** Decorative drifting blocks used behind the menu and the play field. */
export class BlockRain {
  private readonly blocks: FallingBlock[] = []
  private readonly container: Phaser.GameObjects.Container

  constructor(scene: Phaser.Scene, options: BlockRainOptions = {}) {
    const count = options.count ?? 26
    const alpha = options.alpha ?? 0.16
    this.container = scene.add.container(0, 0)

    const area = getVisibleDesignArea()

    for (let i = 0; i < count; i++) {
      const size = 26 + Math.floor(Math.random() * 22)
      const gfx = scene.add.graphics()
      gfx.setAlpha(alpha)
      const block: FallingBlock = {
        gfx,
        x: area.x + Math.random() * area.width,
        y: area.y + Math.random() * area.height,
        speed: 18 + Math.random() * 46,
        size,
        color: PIECES[Math.floor(Math.random() * PIECES.length)].color,
      }
      this.blocks.push(block)
      this.container.add(gfx)
      this.draw(block)
    }
  }

  update(delta: number): void {
    const area = getVisibleDesignArea()
    for (const block of this.blocks) {
      block.y += (block.speed * delta) / 1000
      if (block.y > area.y + area.height + block.size) {
        block.y = area.y - block.size - Math.random() * 200
        block.x = area.x + Math.random() * area.width
      }
      this.draw(block)
    }
  }

  destroy(): void {
    this.container.destroy()
    this.blocks.length = 0
  }

  private draw(block: FallingBlock): void {
    block.gfx.clear()
    drawBlock(block.gfx, block.x, block.y, block.size, block.color)
  }
}
