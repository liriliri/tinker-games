import { defineTexture } from '../defineTexture'
import textures from './textures'
import { createPhotoSurface } from '../../lib/textures/photo'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'
import turfMapUrl from './assets/turf.jpg'
import turfNormalUrl from './assets/turf_normal.jpg'

export const turf = defineTexture({
  ...textures.turf,
  create(options: PhotoSurfaceOptions = {}): PhotoSurface {
    return createPhotoSurface(turfMapUrl, turfNormalUrl, options)
  },
})

export default textures.turf
