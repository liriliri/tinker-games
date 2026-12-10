import Phaser from 'phaser'
import { PIECES, pieceCells, type PieceType } from '../game/tetromino'
import { PREVIEW_CELL } from '../lib/layout'
import { s } from '../lib/scale'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { drawPanel } from '../ui/createPanel'
import { addSharpText } from '../ui/sharpText'
import { drawPiece } from './block'

/** Clearance between the piece and the panel border, in design pixels. */
const INSET = 7

interface PieceBoxOptions {
  x: number
  y: number
  width: number
  height: number
  label?: string
  labelSize?: number
  accent?: number
}

/** A framed box showing one piece, used for the hold slot. */
export class PieceBox {
  private readonly gfx: Phaser.GameObjects.Graphics
  private readonly label: Phaser.GameObjects.Text | null
  /** The room the label takes at the top of the box. */
  private readonly labelSpace: number
  private piece: PieceType | null = null

  constructor(
    scene: Phaser.Scene,
    private readonly options: PieceBoxOptions,
  ) {
    this.gfx = scene.add.graphics()
    this.labelSpace = options.label ? (options.labelSize ?? 10) + 12 : 0
    drawPanel(this.gfx, options.x, options.y, options.width, options.height, {
      border: options.accent ?? COLORS.panelLight,
      fill: COLORS.well,
    })
    this.label = options.label
      ? addSharpText(
          scene,
          s(options.x + options.width / 2),
          s(options.y + 13),
          options.label,
          options.labelSize ?? 10,
          { color: TEXT_COLORS.text, fontStyle: 'bold' },
        ).setOrigin(0.5)
      : null
  }

  setPiece(piece: PieceType | null): void {
    if (this.piece === piece) return
    this.piece = piece
    this.draw()
  }

  destroy(): void {
    this.gfx.destroy()
    this.label?.destroy()
  }

  private draw(): void {
    const { x, y, width, height } = this.options
    this.gfx.clear()
    drawPanel(this.gfx, x, y, width, height, {
      border: this.options.accent ?? COLORS.panelLight,
      fill: COLORS.well,
    })
    if (this.piece === null) return
    const labelSpace = this.labelSpace
    drawPiece(
      this.gfx,
      pieceCells(this.piece, 0),
      PIECES[this.piece].color,
      x + width / 2,
      y + labelSpace + (height - labelSpace) / 2,
      this.cellSize(),
    )
  }

  /**
   * The cell size that keeps the piece clear of the border. Four cells across
   * and two down is the worst case, so both limits are checked before the
   * preview cell size caps it.
   */
  private cellSize(): number {
    const { width, height } = this.options
    const labelSpace = this.labelSpace
    const areaWidth = width - INSET * 2
    const areaHeight = height - labelSpace - INSET * 2
    return Math.max(
      4,
      Math.floor(Math.min(areaWidth / 4, areaHeight / 2, PREVIEW_CELL)),
    )
  }
}
