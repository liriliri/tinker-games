import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createWoodSurface } from './woodSurface'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import woodGoldenMapUrl from './assets/wood_golden.jpg'
import woodGoldenNormalUrl from './assets/wood_golden_normal.jpg'

export const woodGolden = defineTexture({
  ...textures.woodGolden,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createWoodSurface(woodGoldenMapUrl, woodGoldenNormalUrl, options)
  },
})

export default textures.woodGolden
