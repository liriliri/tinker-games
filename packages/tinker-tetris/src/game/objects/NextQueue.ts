import Phaser from 'phaser'
import isEqual from 'licia/isEqual'
import { PIECES, pieceCells, type PieceType } from '../tetromino'
import { NEXT_BOX_WIDTH } from '../../lib/layout'
import { s } from '../../lib/scale'
import { COLORS, TEXT_COLORS } from '../../ui/constants'
import { drawPanel } from '../../ui/createPanel'
import { addSharpText } from '../../ui/sharpText'
import { drawPiece, PREVIEW_INSET, previewCellSize } from './block'

/** Room the label takes at the top of the box. */
const LABEL_SPACE = 26
/** Gap between two previewed pieces, in design pixels. */
const ROW_GAP = 12

interface NextQueueOptions {
  x: number
  y: number
  width?: number
  count: number
  label: string
}

/**
 * The vertical column of upcoming pieces next to the board. The box is only
 * as tall as the pieces it previews, so it does not stretch down the board.
 */
export class NextQueue {
  private readonly gfx: Phaser.GameObjects.Graphics
  private readonly label: Phaser.GameObjects.Text
  private readonly cellSize: number
  private queue: PieceType[] = []

  constructor(
    scene: Phaser.Scene,
    private readonly options: NextQueueOptions,
  ) {
    this.cellSize = previewCellSize(this.width())
    this.gfx = scene.add.graphics()
    drawPanel(this.gfx, options.x, options.y, this.width(), this.height(), {
      // A plain white frame keeps the player colour on the board frame.
      border: COLORS.panel,
      fill: COLORS.panelDark,
      radius: 0,
    })
    this.label = addSharpText(
      scene,
      s(options.x + this.width() / 2),
      s(options.y + 14),
      options.label,
      11,
      { color: TEXT_COLORS.onAccent, fontStyle: 'bold' },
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

  /** The height that fits the label and every previewed piece. */
  private height(): number {
    const rows = this.options.count
    return (
      LABEL_SPACE +
      rows * this.cellSize * 2 +
      (rows - 1) * ROW_GAP +
      PREVIEW_INSET
    )
  }

  private draw(): void {
    const { x, y } = this.options
    const width = this.width()
    this.gfx.clear()
    drawPanel(this.gfx, x, y, width, this.height(), {
      border: COLORS.panel,
      fill: COLORS.panelDark,
      radius: 0,
    })

    for (let i = 0; i < this.queue.length; i++) {
      const piece = this.queue[i]
      const top = y + LABEL_SPACE + i * (this.cellSize * 2 + ROW_GAP)
      drawPiece(
        this.gfx,
        pieceCells(piece, 0),
        PIECES[piece].color,
        x + width / 2,
        top + this.cellSize,
        this.cellSize,
      )
    }
  }
}
