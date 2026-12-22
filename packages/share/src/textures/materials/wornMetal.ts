import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createPhotoSurface } from '../../lib/textures/photo'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import metalMapUrl from './assets/worn_metal.jpg'
import metalNormalUrl from './assets/worn_metal_normal.jpg'

export const wornMetal = defineTexture({
  ...textures.wornMetal,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createPhotoSurface(metalMapUrl, metalNormalUrl, options)
  },
})

export default textures.wornMetal
