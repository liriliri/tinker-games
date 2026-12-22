import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createPhotoSurface } from '../../lib/textures/photo'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import grassMapUrl from './assets/grass_ground.jpg'
import grassNormalUrl from './assets/grass_ground_normal.jpg'

export const grassGround = defineTexture({
  ...textures.grassGround,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createPhotoSurface(grassMapUrl, grassNormalUrl, options)
  },
})

export default textures.grassGround
