import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createPhotoSurface } from '../../lib/textures/photo'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import cobbleMapUrl from './assets/cobblestone.jpg'
import cobbleNormalUrl from './assets/cobblestone_normal.jpg'

export const cobblestone = defineTexture({
  ...textures.cobblestone,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createPhotoSurface(cobbleMapUrl, cobbleNormalUrl, options)
  },
})

export default textures.cobblestone
