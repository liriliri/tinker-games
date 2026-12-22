import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createPhotoSurface } from '../../lib/textures/photo'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import sandMapUrl from './assets/sand.jpg'
import sandNormalUrl from './assets/sand_normal.jpg'

export const sand = defineTexture({
  ...textures.sand,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createPhotoSurface(sandMapUrl, sandNormalUrl, options)
  },
})

export default textures.sand
