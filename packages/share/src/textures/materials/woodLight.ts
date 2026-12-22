import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createWoodSurface } from './woodSurface'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import woodLightMapUrl from './assets/wood_light.jpg'
import woodLightNormalUrl from './assets/wood_light_normal.jpg'

export const woodLight = defineTexture({
  ...textures.woodLight,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createWoodSurface(woodLightMapUrl, woodLightNormalUrl, options)
  },
})

export default textures.woodLight
