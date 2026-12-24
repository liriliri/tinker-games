import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import brickMapUrl from './assets/brick_wall.jpg'
import brickNormalUrl from './assets/brick_wall_normal.jpg'

export const brickWall = definePhotoTexture(
  textures.brickWall,
  brickMapUrl,
  brickNormalUrl,
)

export default textures.brickWall
