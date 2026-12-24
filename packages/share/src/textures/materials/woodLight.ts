import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import { createWoodSurface } from './woodSurface'
import woodLightMapUrl from './assets/wood_light.jpg'
import woodLightNormalUrl from './assets/wood_light_normal.jpg'

export const woodLight = definePhotoTexture(
  textures.woodLight,
  woodLightMapUrl,
  woodLightNormalUrl,
  createWoodSurface,
)

export default textures.woodLight
