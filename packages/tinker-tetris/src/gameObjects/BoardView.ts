import Phaser from 'phaser'
import type { Board } from '../game/board'
import { GARBAGE_VALUE } from '../game/board'
import { BOARD_WIDTH, HIDDEN_ROWS, VISIBLE_ROWS } from '../game/constants'
import { PIECES, pieceCells, type PieceType } from '../game/tetromino'
import type { Rotation } from '../game/srs'
import { BOARD_FRAME_THICKNESS, CELL } from '../lib/layout'
import { s } from '../lib/scale'
import { fillSmoothRoundedRect, shade } from '../lib/util'
import { COLORS } from '../ui/constants'
import { drawBlock } from './block'

interface BoardViewOptions {
  x: number
  y: number
  frameColor?: number
}

const FRAME_OUTLINE = 2

/**
 * Draws one play field. Locked cells are redrawn only when the board version
 * changes; the falling piece is redrawn every frame.
 */
export class BoardView {
  readonly container: Phaser.GameObjects.Container

  private readonly well: Phaser.GameObjects.Graphics
  private readonly blocks: Phaser.GameObjects.Graphics
  private readonly active: Phaser.GameObjects.Graphics
  private readonly flash: Phaser.GameObjects.Graphics

  private board: Board | null = null
  private drawnVersion = -1
  private piece: PieceType | null = null
  private rotation: Rotation = 0
  private pieceX = 0
  private pieceY = 0
  private ghostY = 0

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly options: BoardViewOptions,
  ) {
    this.container = scene.add.container(0, 0)
    this.well = scene.add.graphics()
    this.blocks = scene.add.graphics()
    this.active = scene.add.graphics()
    this.flash = scene.add.graphics()
    this.container.add([this.well, this.blocks, this.active, this.flash])
    this.drawWell()
  }

  setBoard(board: Board): void {
    if (this.board === board) return
    this.board = board
    this.drawnVersion = -1
  }

  setPiece(
    piece: PieceType | null,
    rotation: Rotation,
    x: number,
    y: number,
    ghostY: number,
  ): void {
    this.piece = piece
    this.rotation = rotation
    this.pieceX = x
    this.pieceY = y
    this.ghostY = ghostY
  }

  /**
   * Marks the rows that are about to collapse; the board itself has already
   * dropped them by the time this runs.
   */
  flashRows(rows: number[]): void {
    this.flash.clear()
    for (const row of rows) {
      const screenY = row - HIDDEN_ROWS
      if (screenY < 0 || screenY >= VISIBLE_ROWS) continue
      this.flash.fillStyle(0xffffff, 1)
      this.flash.fillRect(
        s(this.options.x),
        s(this.options.y + screenY * CELL),
        s(CELL * BOARD_WIDTH),
        s(CELL),
      )
    }
    this.scene.tweens.add({
      targets: this.flash,
      alpha: 0,
      duration: 260,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.flash.clear()
        this.flash.setAlpha(1)
      },
    })
  }

  /** A short jolt that gives a heavy clear some weight. */
  shake(amount: number): void {
    this.scene.tweens.killTweensOf(this.container)
    this.container.setX(0)
    this.scene.tweens.add({
      targets: this.container,
      x: s(amount),
      duration: 45,
      yoyo: true,
      repeat: 3,
      onComplete: () => this.container.setX(0),
    })
  }

  /** Call once per frame; cheap when the board did not change. */
  render(): void {
    if (this.board && this.board.version !== this.drawnVersion) {
      this.drawBlocks()
    }
    this.drawActive()
  }

  destroy(): void {
    this.container.destroy()
  }

  private drawWell(): void {
    const { x, y } = this.options
    const width = CELL * BOARD_WIDTH
    const height = CELL * VISIBLE_ROWS
    const frame = this.options.frameColor ?? COLORS.player1
    const thickness = BOARD_FRAME_THICKNESS
    const outer = thickness + FRAME_OUTLINE
    const outerRadius = s(outer + 4)
    const gfx = this.well
    gfx.clear()

    fillSmoothRoundedRect(
      gfx,
      s(x - outer),
      s(y - outer + 6),
      s(width + outer * 2),
      s(height + outer * 2),
      outerRadius,
      COLORS.shadow,
      0.4,
    )
    fillSmoothRoundedRect(
      gfx,
      s(x - outer),
      s(y - outer),
      s(width + outer * 2),
      s(height + outer * 2),
      outerRadius,
      COLORS.outline,
    )
    fillSmoothRoundedRect(
      gfx,
      s(x - thickness),
      s(y - thickness),
      s(width + thickness * 2),
      s(height + thickness * 2),
      s(thickness + 2),
      frame,
    )
    fillSmoothRoundedRect(
      gfx,
      s(x - thickness + 4),
      s(y - thickness + 2),
      s(width + thickness * 2 - 8),
      s(thickness * 0.4),
      s(2),
      shade(frame, 0.55),
      0.85,
    )

    gfx.fillStyle(COLORS.outline, 1)
    gfx.fillRect(s(x - 2), s(y - 2), s(width + 4), s(height + 4))
    gfx.fillStyle(COLORS.well, 1)
    gfx.fillRect(s(x), s(y), s(width), s(height))

    gfx.lineStyle(s(1), COLORS.wellGrid, 0.6)
    for (let col = 1; col < BOARD_WIDTH; col++) {
      gfx.lineBetween(s(x + col * CELL), s(y), s(x + col * CELL), s(y + height))
    }
    for (let row = 1; row < VISIBLE_ROWS; row++) {
      gfx.lineBetween(s(x), s(y + row * CELL), s(x + width), s(y + row * CELL))
    }
  }

  private drawBlocks(): void {
    const board = this.board
    if (!board) return
    this.drawnVersion = board.version
    this.blocks.clear()
    const { x, y } = this.options
    for (let row = HIDDEN_ROWS; row < HIDDEN_ROWS + VISIBLE_ROWS; row++) {
      for (let col = 0; col < BOARD_WIDTH; col++) {
        const value = board.get(col, row)
        if (value < 0) continue
        const color =
          value === GARBAGE_VALUE ? COLORS.garbage : PIECES[value].color
        drawBlock(
          this.blocks,
          x + col * CELL,
          y + (row - HIDDEN_ROWS) * CELL,
          CELL,
          color,
        )
      }
    }
  }

  private drawActive(): void {
    this.active.clear()
    if (this.piece === null) return
    const { x, y } = this.options
    const cells = pieceCells(this.piece, this.rotation)
    const color = PIECES[this.piece].color

    for (const cell of cells) {
      const row = this.ghostY + cell.y
      if (row < HIDDEN_ROWS) continue
      const px = s(x + (this.pieceX + cell.x) * CELL)
      const py = s(y + (row - HIDDEN_ROWS) * CELL)
      this.active.fillStyle(color, 0.2)
      this.active.fillRoundedRect(
        px + s(1),
        py + s(1),
        s(CELL - 2),
        s(CELL - 2),
        s(5),
      )
      this.active.lineStyle(s(2), color, 0.85)
      this.active.strokeRoundedRect(
        px + s(2),
        py + s(2),
        s(CELL - 4),
        s(CELL - 4),
        s(4),
      )
    }

    for (const cell of cells) {
      const row = this.pieceY + cell.y
      if (row < HIDDEN_ROWS) continue
      drawBlock(
        this.active,
        x + (this.pieceX + cell.x) * CELL,
        y + (row - HIDDEN_ROWS) * CELL,
        CELL,
        color,
      )
    }
  }
}
