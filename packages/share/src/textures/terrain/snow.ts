import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createPhotoSurface } from '../../lib/textures/photo'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import snowMapUrl from './assets/snow.jpg'
import snowNormalUrl from './assets/snow_normal.jpg'

export const snow = defineTexture({
  ...textures.snow,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createPhotoSurface(snowMapUrl, snowNormalUrl, options)
  },
})

export default textures.snow
