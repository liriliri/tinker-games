import { BRICK_GRID, FIELD_BLOCKS, STEEL_GRID } from './constants'
import { TankBattlefieldLayout } from './layout'
import type { StageDefinition } from './stages'

export function drawTankBattlefieldThumbnail(
  canvas: HTMLCanvasElement,
  stage: StageDefinition,
) {
  const layout = TankBattlefieldLayout.fromStage(stage)
  const ctx = canvas.getContext('2d')!
  const size = Math.min(canvas.width, canvas.height)
  const ox = (canvas.width - size) / 2
  const oy = (canvas.height - size) / 2
  const cell = size / FIELD_BLOCKS

  ctx.fillStyle = '#2d4559'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#c9be9e'
  ctx.fillRect(ox - 2, oy - 2, size + 4, size + 4)
  ctx.fillStyle = '#8b9098'
  ctx.fillRect(ox, oy, size, size)

  for (let row = 0; row < FIELD_BLOCKS; row += 1) {
    for (let col = 0; col < FIELD_BLOCKS; col += 1) {
      const idx = row * FIELD_BLOCKS + col
      const x = ox + col * cell
      const y = oy + row * cell
      if (layout.snows[idx]) {
        ctx.fillStyle = '#e5ebf2'
        ctx.fillRect(x, y, cell + 0.3, cell + 0.3)
      }
      if (layout.rivers[idx]) {
        ctx.fillStyle = '#2e7cb5'
        ctx.fillRect(x, y, cell + 0.3, cell + 0.3)
      }
    }
  }

  ctx.fillStyle = '#b9533c'
  for (let index = 0; index < BRICK_GRID * BRICK_GRID; index += 1) {
    if (!layout.bricks[index]) continue
    const r = layout.brickRect(index)
    ctx.fillRect(
      ox + r.x * cell,
      oy + r.y * cell,
      Math.max(0.8, r.width * cell),
      Math.max(0.8, r.height * cell),
    )
  }

  ctx.fillStyle = '#d4dae2'
  for (let index = 0; index < STEEL_GRID * STEEL_GRID; index += 1) {
    if (!layout.steels[index]) continue
    const r = layout.steelRect(index)
    ctx.fillRect(
      ox + r.x * cell,
      oy + r.y * cell,
      Math.max(1, r.width * cell),
      Math.max(1, r.height * cell),
    )
  }

  ctx.fillStyle = '#3b8c3b'
  for (let row = 0; row < FIELD_BLOCKS; row += 1) {
    for (let col = 0; col < FIELD_BLOCKS; col += 1) {
      if (!layout.forests[row * FIELD_BLOCKS + col]) continue
      ctx.fillRect(ox + col * cell, oy + row * cell, cell, cell)
    }
  }

  if (layout.eagle) {
    ctx.fillStyle = '#f2c14e'
    ctx.fillRect(
      ox + (layout.eagle.x + 0.15) * cell,
      oy + (layout.eagle.y + 0.15) * cell,
      cell * 0.7,
      cell * 0.7,
    )
  }
}
