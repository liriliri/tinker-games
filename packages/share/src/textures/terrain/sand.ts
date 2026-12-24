import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import sandMapUrl from './assets/sand.jpg'
import sandNormalUrl from './assets/sand_normal.jpg'

export const sand = definePhotoTexture(textures.sand, sandMapUrl, sandNormalUrl)

export default textures.sand
