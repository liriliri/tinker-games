import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createWoodSurface } from './woodSurface'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import woodDarkMapUrl from './assets/wood_dark.jpg'
import woodDarkNormalUrl from './assets/wood_dark_normal.jpg'

export const woodDark = defineTexture({
  ...textures.woodDark,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createWoodSurface(woodDarkMapUrl, woodDarkNormalUrl, options)
  },
})

export default textures.woodDark
