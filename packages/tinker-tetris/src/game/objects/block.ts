import Phaser from 'phaser'
import max from 'licia/max'
import min from 'licia/min'
import type { Cell } from '../tetromino'
import { PREVIEW_CELL } from '../../lib/layout'
import { s } from '../../lib/scale'
import { shade } from '../../lib/util'

/** Clearance between a previewed piece and the panel border. */
export const PREVIEW_INSET = 7

/**
 * The cell size of a previewed piece. A piece is at most four cells wide and
 * two cells tall, so the box width sets the limit and the height only
 * tightens it.
 */
export function previewCellSize(
  width: number,
  height?: number,
  labelSpace = 0,
): number {
  const limits = [(width - PREVIEW_INSET * 2) / 4, PREVIEW_CELL]
  if (height !== undefined) {
    limits.push((height - labelSpace - PREVIEW_INSET * 2) / 2)
  }
  return Math.max(4, Math.floor(Math.min(...limits)))
}

/**
 * Draws one candy-style cell: a dark rim, a lip along the bottom, the piece
 * colour and a gloss spot, so blocks read as glossy tiles instead of flat
 * squares. Every inset is a fraction of the cell so previews scale too.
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
  const rim = Math.max(1, Math.round(sz * 0.07))
  const radius = sz * 0.24
  const body = sz - rim * 2
  const lip = body * 0.14
  const bodyRadius = Math.max(1, radius - rim)

  gfx.fillStyle(shade(color, -0.6), 1)
  gfx.fillRoundedRect(sx, sy, sz, sz, radius)

  gfx.fillStyle(shade(color, -0.3), 1)
  gfx.fillRoundedRect(sx + rim, sy + rim, body, body, bodyRadius)

  gfx.fillStyle(color, 1)
  gfx.fillRoundedRect(sx + rim, sy + rim, body, body - lip, bodyRadius)

  const inset = body * 0.13
  const crown = body - inset * 2
  const crownRadius = Math.max(1, bodyRadius * 0.6)
  gfx.fillStyle(shade(color, 0.3), 1)
  gfx.fillRoundedRect(
    sx + rim + inset,
    sy + rim + inset,
    crown,
    crown * 0.7,
    crownRadius,
  )

  gfx.fillStyle(0xffffff, 0.6)
  gfx.fillRoundedRect(
    sx + rim + inset + crown * 0.1,
    sy + rim + inset + crown * 0.1,
    crown * 0.4,
    Math.max(1, crown * 0.16),
    crownRadius * 0.5,
  )
}

/** Draws a piece centred inside a square area, scaled to the given cell size. */
export function drawPiece(
  gfx: Phaser.GameObjects.Graphics,
  cells: Cell[],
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
