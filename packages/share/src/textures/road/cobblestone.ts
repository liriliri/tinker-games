import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import cobbleMapUrl from './assets/cobblestone.jpg'
import cobbleNormalUrl from './assets/cobblestone_normal.jpg'

export const cobblestone = definePhotoTexture(
  textures.cobblestone,
  cobbleMapUrl,
  cobbleNormalUrl,
)

export default textures.cobblestone
