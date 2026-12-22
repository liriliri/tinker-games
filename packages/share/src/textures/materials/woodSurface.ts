import { createPhotoSurface } from '../../lib/textures/photo'
import type { PhotoSurface, PhotoSurfaceOptions } from '../types'

/**
 * Wood grain runs across the board, so the maps turn a quarter turn around
 * their middle.
 */
export function createWoodSurface(
  mapUrl: string,
  normalUrl: string,
  options: PhotoSurfaceOptions = {},
): PhotoSurface {
  return createPhotoSurface(mapUrl, normalUrl, {
    rotation: Math.PI / 2,
    center: 0.5,
    ...options,
  })
}
