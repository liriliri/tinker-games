import Phaser from 'phaser'
import type { Board } from '../game/board'
import { GARBAGE_VALUE } from '../game/board'
import { BOARD_WIDTH, HIDDEN_ROWS, VISIBLE_ROWS } from '../game/constants'
import { PIECES, pieceCells, type PieceType } from '../game/tetromino'
import type { Rotation } from '../game/srs'
import { CELL } from '../lib/layout'
import { s } from '../lib/scale'
import { COLORS } from '../ui/constants'
import { drawBlock } from './block'

interface BoardViewOptions {
  x: number
  y: number
}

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
  private showGhost = true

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

  setGhostVisible(visible: boolean): void {
    this.showGhost = visible
  }

  /** White flash over the rows that are being cleared. */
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
    this.well.clear()
    this.well.fillStyle(COLORS.well, 1)
    this.well.fillRect(s(x), s(y), s(width), s(height))

    this.well.lineStyle(s(1), COLORS.grid, 1)
    for (let col = 1; col < BOARD_WIDTH; col++) {
      this.well.lineBetween(
        s(x + col * CELL),
        s(y),
        s(x + col * CELL),
        s(y + height),
      )
    }
    for (let row = 1; row < VISIBLE_ROWS; row++) {
      this.well.lineBetween(
        s(x),
        s(y + row * CELL),
        s(x + width),
        s(y + row * CELL),
      )
    }

    this.well.lineStyle(s(2), COLORS.panelLight, 1)
    this.well.strokeRect(s(x), s(y), s(width), s(height))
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

    if (this.showGhost) {
      const color = PIECES[this.piece].color
      for (const cell of cells) {
        const row = this.ghostY + cell.y
        if (row < HIDDEN_ROWS) continue
        const px = x + (this.pieceX + cell.x) * CELL
        const py = y + (row - HIDDEN_ROWS) * CELL
        this.active.fillStyle(COLORS.shadow, 0.35)
        this.active.fillRect(s(px + 2), s(py + 2), s(CELL - 4), s(CELL - 4))
        this.active.lineStyle(s(1.5), color, 0.45)
        this.active.strokeRect(s(px + 2), s(py + 2), s(CELL - 4), s(CELL - 4))
      }
    }

    for (const cell of cells) {
      const row = this.pieceY + cell.y
      if (row < HIDDEN_ROWS) continue
      drawBlock(
        this.active,
        x + (this.pieceX + cell.x) * CELL,
        y + (row - HIDDEN_ROWS) * CELL,
        CELL,
        PIECES[this.piece].color,
      )
    }
  }
}
