import * as THREE from 'three'
import { defineTexture } from '../../textures/defineTexture'
import type {
  PhotoSurface,
  PhotoSurfaceOptions,
  TextureInfo,
} from '../../textures/types'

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
  const {
    repeat = 1,
    anisotropy = DEFAULT_ANISOTROPY,
    rotation = 0,
    center = 0,
    onLoad,
  } = options
  const loader = new THREE.TextureLoader()

  let pending = 2
  const handleLoad = () => {
    pending -= 1
    if (pending === 0) onLoad?.()
  }

  const map = loader.load(mapUrl, handleLoad)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.anisotropy = anisotropy
  map.repeat.set(repeat, repeat)
  map.center.set(center, center)
  map.rotation = rotation

  const normalMap = loader.load(normalUrl, handleLoad)
  normalMap.colorSpace = THREE.NoColorSpace
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping
  normalMap.anisotropy = anisotropy
  normalMap.repeat.set(repeat, repeat)
  normalMap.center.set(center, center)
  normalMap.rotation = rotation

  return { map, normalMap }
}

type PhotoTextureInfo = TextureInfo & { type: 'photo' }

export function definePhotoTexture<T extends PhotoTextureInfo>(
  info: T,
  mapUrl: string,
  normalUrl: string,
  factory: typeof createPhotoSurface = createPhotoSurface,
) {
  return defineTexture({
    ...info,
    create(options: PhotoSurfaceOptions = {}): PhotoSurface {
      return factory(mapUrl, normalUrl, options)
    },
  })
}
