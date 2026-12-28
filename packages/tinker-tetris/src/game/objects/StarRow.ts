import Phaser from 'phaser'
import { s } from '../../lib/scale'
import { COLORS } from '../../ui/constants'

/** Outer radius of one star, in design pixels. */
const STAR_RADIUS = 11
const STAR_GAP = 6
/** Inner radius of a five-pointed star, as a share of the outer radius. */
const INNER_RATIO = 0.382

export type StarAlign = 'left' | 'right'

interface StarRowOptions {
  x: number
  y: number
  count: number
  align?: StarAlign
}

/**
 * A row of five-pointed stars that counts the rounds a player has won: the
 * won ones are filled yellow, the ones still up for grabs stay empty.
 */
export class StarRow {
  private readonly graphics: Phaser.GameObjects.Graphics
  private readonly options: StarRowOptions
  private wins = 0

  constructor(scene: Phaser.Scene, options: StarRowOptions) {
    this.options = options
    this.graphics = scene.add.graphics()
    this.draw()
  }

  setWins(wins: number): void {
    if (wins === this.wins) return
    this.wins = wins
    this.draw()
  }

  destroy(): void {
    this.graphics.destroy()
  }

  private draw(): void {
    const gfx = this.graphics
    gfx.clear()

    const { x, y, count, align } = this.options
    const width = count * STAR_RADIUS * 2 + (count - 1) * STAR_GAP
    const startX = align === 'right' ? x - width : x
    const radius = s(STAR_RADIUS)
    const inner = radius * INNER_RATIO

    for (let i = 0; i < count; i++) {
      const centerX = s(startX + STAR_RADIUS + i * (STAR_RADIUS * 2 + STAR_GAP))
      const centerY = s(y)
      const points: Phaser.Geom.Point[] = []
      for (let p = 0; p < 10; p++) {
        const angle = -Math.PI / 2 + (p * Math.PI) / 5
        const r = p % 2 === 0 ? radius : inner
        points.push(
          new Phaser.Geom.Point(
            centerX + Math.cos(angle) * r,
            centerY + Math.sin(angle) * r,
          ),
        )
      }

      if (i < this.wins) {
        gfx.fillStyle(COLORS.highlight, 1)
        gfx.fillPoints(points, true)
        gfx.lineStyle(Math.max(1, s(2)), COLORS.outline, 1)
        gfx.strokePoints(points, true, true)
      } else {
        // Left hollow: the sky shows through, a bright white rim keeps the
        // slot readable against the background.
        gfx.fillStyle(0xffffff, 0.16)
        gfx.fillPoints(points, true)
        gfx.lineStyle(Math.max(1, s(2)), 0xffffff, 0.9)
        gfx.strokePoints(points, true, true)
      }
    }
  }
}
