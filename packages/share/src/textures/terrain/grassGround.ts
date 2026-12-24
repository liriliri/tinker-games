import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import grassMapUrl from './assets/grass_ground.jpg'
import grassNormalUrl from './assets/grass_ground_normal.jpg'

export const grassGround = definePhotoTexture(
  textures.grassGround,
  grassMapUrl,
  grassNormalUrl,
)

export default textures.grassGround
