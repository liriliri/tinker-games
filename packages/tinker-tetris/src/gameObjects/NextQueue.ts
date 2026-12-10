import Phaser from 'phaser'
import isEqual from 'licia/isEqual'
import { PIECES, pieceCells, type PieceType } from '../game/tetromino'
import { NEXT_BOX_WIDTH, PREVIEW_CELL } from '../lib/layout'
import { s } from '../lib/scale'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { drawPanel } from '../ui/createPanel'
import { addSharpText } from '../ui/sharpText'
import { drawPiece } from './block'

interface NextQueueOptions {
  x: number
  y: number
  width?: number
  height: number
  count: number
  label: string
  accent?: number
}

/** The vertical column of upcoming pieces next to the board. */
export class NextQueue {
  private readonly gfx: Phaser.GameObjects.Graphics
  private readonly label: Phaser.GameObjects.Text
  private queue: PieceType[] = []

  constructor(
    scene: Phaser.Scene,
    private readonly options: NextQueueOptions,
  ) {
    this.gfx = scene.add.graphics()
    drawPanel(this.gfx, options.x, options.y, this.width(), options.height, {
      border: options.accent ?? COLORS.panelLight,
      fill: COLORS.well,
    })
    this.label = addSharpText(
      scene,
      s(options.x + this.width() / 2),
      s(options.y + 14),
      options.label,
      11,
      { color: TEXT_COLORS.text, fontStyle: 'bold' },
    ).setOrigin(0.5)
  }

  setQueue(queue: PieceType[]): void {
    const next = queue.slice(0, this.options.count)
    if (isEqual(next, this.queue)) return
    this.queue = next
    this.draw()
  }

  destroy(): void {
    this.gfx.destroy()
    this.label.destroy()
  }

  private width(): number {
    return this.options.width ?? NEXT_BOX_WIDTH
  }

  private draw(): void {
    const { x, y, height, count } = this.options
    const width = this.width()
    this.gfx.clear()
    drawPanel(this.gfx, x, y, width, height, {
      border: this.options.accent ?? COLORS.panelLight,
      fill: COLORS.well,
    })

    const slot = (height - 26) / count
    const previewSize = Math.min(slot - 6, width - 10)
    for (let i = 0; i < this.queue.length; i++) {
      const piece = this.queue[i]
      const centerY = y + 26 + slot * i + slot / 2
      drawPiece(
        this.gfx,
        pieceCells(piece, 0),
        PIECES[piece].color,
        x + width / 2,
        centerY,
        Math.min(previewSize / 4, PREVIEW_CELL),
      )
    }
  }
}
