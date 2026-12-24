import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import metalMapUrl from './assets/worn_metal.jpg'
import metalNormalUrl from './assets/worn_metal_normal.jpg'

export const wornMetal = definePhotoTexture(
  textures.wornMetal,
  metalMapUrl,
  metalNormalUrl,
)

export default textures.wornMetal
