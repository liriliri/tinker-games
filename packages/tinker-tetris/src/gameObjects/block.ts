import Phaser from 'phaser'
import max from 'licia/max'
import min from 'licia/min'
import { s } from '../lib/scale'
import { shade } from '../lib/util'

/**
 * Draws one tetromino cell with a bevelled look: a dark base, the piece
 * colour and a bright bar along the top edge.
 */
export function drawBlock(
  gfx: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  size: number,
  color: number,
): void {
  const sx = s(x)
  const sy = s(y)
  const sz = s(size)
  const radius = s(3)

  gfx.fillStyle(shade(color, -0.45), 1)
  gfx.fillRoundedRect(sx + s(1), sy + s(1), sz - s(2), sz - s(2), radius)

  gfx.fillStyle(color, 1)
  gfx.fillRoundedRect(sx, sy, sz - s(1), sz - s(1), radius)

  gfx.fillStyle(shade(color, 0.45), 1)
  gfx.fillRoundedRect(sx + s(2), sy + s(2), sz - s(5), s(3), s(1.5))
}

/** Draws a piece centred inside a square area, scaled to the given cell size. */
export function drawPiece(
  gfx: Phaser.GameObjects.Graphics,
  cells: { x: number; y: number }[],
  color: number,
  centerX: number,
  centerY: number,
  cellSize: number,
): void {
  if (cells.length === 0) return
  const xs = cells.map((cell) => cell.x)
  const ys = cells.map((cell) => cell.y)
  const minX = min(...xs)
  const maxX = max(...xs)
  const minY = min(...ys)
  const maxY = max(...ys)
  const width = (maxX - minX + 1) * cellSize
  const height = (maxY - minY + 1) * cellSize
  const originX = centerX - width / 2 - minX * cellSize
  const originY = centerY - height / 2 - minY * cellSize

  for (const cell of cells) {
    drawBlock(
      gfx,
      originX + cell.x * cellSize,
      originY + cell.y * cellSize,
      cellSize,
      color,
    )
  }
}
