import { braidMaze, generateSquareMaze, pickLevelLayout, type LevelLayout, type MazeGrid } from './maze'

const PREVIEW_DIMENSION = 11

let cachedPreviewMaze: { maze: MazeGrid; layout: LevelLayout } | undefined
export function getPreviewMaze() {
  if (!cachedPreviewMaze) {
    const maze = generateSquareMaze(PREVIEW_DIMENSION)
    braidMaze(maze, 0.1)
    const layout = pickLevelLayout(maze)
    cachedPreviewMaze = { maze, layout }
  }
  return cachedPreviewMaze
}

export function drawBallMazeThumbnail(canvas: HTMLCanvasElement) {
  const { maze, layout } = getPreviewMaze()
  const dim = maze.dimension
  const ctx = canvas.getContext('2d')!
  const size = Math.min(canvas.width, canvas.height) - 8
  const ox = (canvas.width - size) / 2
  const oy = (canvas.height - size) / 2
  const cell = size / dim

  ctx.fillStyle = '#3f5a33'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#d4c3aa'
  ctx.fillRect(ox, oy, size, size)

  ctx.fillStyle = '#6f4232'
  for (let i = 0; i < dim; i++) {
    for (let j = 0; j < dim; j++) {
      if (!maze[i][j]) continue
      ctx.fillRect(ox + i * cell, oy + j * cell, cell + 0.3, cell + 0.3)
    }
  }

  ctx.fillStyle = '#d6dce3'
  ctx.beginPath()
  ctx.arc(
    ox + (layout.startX + 0.5) * cell,
    oy + (layout.startY + 0.5) * cell,
    cell * 0.35,
    0,
    Math.PI * 2,
  )
  ctx.fill()
}
