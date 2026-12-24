import { definePhotoTexture } from '../../lib/textures/photo'
import textures from './textures'
import turfMapUrl from './assets/turf.jpg'
import turfNormalUrl from './assets/turf_normal.jpg'

export const turf = definePhotoTexture(textures.turf, turfMapUrl, turfNormalUrl)

export default textures.turf
