import { TRACKS, TrackLayout } from '../scenes/track'
import { STAGES } from '../scenes/tank-battlefield'
import { drawTankBattlefieldThumbnail } from '../scenes/tank-battlefield/thumbnail'
import { drawBallMazeThumbnail } from '../scenes/ball-maze/thumbnail'
import type { Preview } from './shaders'
import type { Model, ModelOptions } from './models'

const names: Record<string, string> = {
  spielberg: 'Red Bull Ring',
  istanbul_park: 'Istanbul Park',
  watkins_glen: 'Watkins Glen',
  road_america: 'Road America',
  chang: 'Chang International',
  le_mans_82: 'Le Mans 1982',
}

export type SceneEntry = Model & {
  create(options?: ModelOptions): Promise<Preview>
  drawThumbnail(canvas: HTMLCanvasElement): void
}

export const trackScenes: SceneEntry[] = TRACKS.map((track) => {
  const name = names[track.id] ?? track.id
  return {
    id: track.id,
    name,
    category: 'Scenes',
    group: 'Track',
    preview: { elevation: Math.PI / 3 },
    search: `track ${track.id} ${name} ${track.country ?? ''}`.toLowerCase(),
    async create() {
      const { createTrackPreview } =
        await import('../scenes/track/preview')
      return createTrackPreview(track)
    },
    drawThumbnail(canvas) {
      const layout = new TrackLayout(track)
      layout.prepareLayout()
      const { minX, maxX, minZ, maxZ } = layout.getCoreBounds()
      const scale = Math.min(
        canvas.width / (maxX - minX),
        canvas.height / (maxZ - minZ),
      )
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#34463e'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.beginPath()
      for (const { position } of layout.samples)
        ctx.lineTo(
          (position.x - (minX + maxX) / 2) * scale,
          (position.z - (minZ + maxZ) / 2) * scale,
        )
      ctx.closePath()
      ctx.strokeStyle = '#dce6df'
      ctx.lineWidth = 2
      ctx.stroke()
    },
  }
})

export const standaloneScenes: SceneEntry[] = [
  {
    id: 'tank-battlefield',
    name: 'Tank Battlefield',
    category: 'Scenes',
    group: 'Standalone',
    preview: { elevation: Math.PI / 3 },
    search: 'tank battlefield standalone stage',
    async create(options) {
      const { createTankBattlefieldPreview } =
        await import('../scenes/tank-battlefield/preview')
      return createTankBattlefieldPreview(options)
    },
    drawThumbnail(canvas) {
      drawTankBattlefieldThumbnail(canvas, STAGES[0])
    },
  },
  {
    id: 'ball-maze',
    name: 'Ball Maze',
    category: 'Scenes',
    group: 'Standalone',
    preview: { elevation: Math.PI / 3 },
    search: 'ball maze standalone labyrinth',
    async create(options) {
      const { createBallMazePreview } =
        await import('../scenes/ball-maze/preview')
      return createBallMazePreview(options)
    },
    drawThumbnail(canvas) {
      drawBallMazeThumbnail(canvas)
    },
  },
]

export const scenes: SceneEntry[] = [...trackScenes, ...standaloneScenes]
