import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createPhotoSurface } from '../../lib/textures/photo'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import brickMapUrl from './assets/brick_wall.jpg'
import brickNormalUrl from './assets/brick_wall_normal.jpg'

export const brickWall = defineTexture({
  ...textures.brickWall,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createPhotoSurface(brickMapUrl, brickNormalUrl, options)
  },
})

export default textures.brickWall
