import * as THREE from 'three'
import type { PhotoSurface, PhotoSurfaceOptions } from '../../textures/types'

const DEFAULT_ANISOTROPY = 4

/**
 * Load a photo surface from an albedo / normal pair.
 *
 * The rest of the package bakes its maps procedurally and ships the bytes to
 * the main thread through a worker. A surface backed by an HTML image cannot
 * take that route, so it loads here instead.
 */
export function createPhotoSurface(
  mapUrl: string,
  normalUrl: string,
  options: PhotoSurfaceOptions = {},
): PhotoSurface {
  const { repeat = 1, anisotropy = DEFAULT_ANISOTROPY } = options
  const loader = new THREE.TextureLoader()

  const map = loader.load(mapUrl)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.anisotropy = anisotropy
  map.repeat.set(repeat, repeat)

  const normalMap = loader.load(normalUrl)
  normalMap.colorSpace = THREE.NoColorSpace
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping
  normalMap.anisotropy = anisotropy
  normalMap.repeat.set(repeat, repeat)

  return { map, normalMap }
}
