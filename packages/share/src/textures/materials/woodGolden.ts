import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import { createWoodSurface } from './woodSurface'
import woodGoldenMapUrl from './assets/wood_golden.jpg'
import woodGoldenNormalUrl from './assets/wood_golden_normal.jpg'

export const woodGolden = definePhotoTexture(
  textures.woodGolden,
  woodGoldenMapUrl,
  woodGoldenNormalUrl,
  createWoodSurface,
)

export default textures.woodGolden
