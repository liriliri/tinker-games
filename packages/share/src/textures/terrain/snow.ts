import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import snowMapUrl from './assets/snow.jpg'
import snowNormalUrl from './assets/snow_normal.jpg'

export const snow = definePhotoTexture(textures.snow, snowMapUrl, snowNormalUrl)

export default textures.snow
