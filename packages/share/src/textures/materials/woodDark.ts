import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import { createWoodSurface } from './woodSurface'
import woodDarkMapUrl from './assets/wood_dark.jpg'
import woodDarkNormalUrl from './assets/wood_dark_normal.jpg'

export const woodDark = definePhotoTexture(
  textures.woodDark,
  woodDarkMapUrl,
  woodDarkNormalUrl,
  createWoodSurface,
)

export default textures.woodDark
