import type { SurfaceMaps } from 'tinker-share/lib/textures/texture'
import * as THREE from 'three'

function cloneDataTexture(source: THREE.DataTexture) {
  const texture = source.clone()
  texture.needsUpdate = true
  return texture
}

export function concreteMaterialParameters(
  maps: SurfaceMaps,
  options: {
    repeat?: number
    color?: number
    roughness?: number
    metalness?: number
    normalScale?: number
    /** When true, clone maps so each material can use its own UV repeat. */
    exclusive?: boolean
  } = {},
) {
  const repeat = options.repeat ?? 4
  const map = options.exclusive ? cloneDataTexture(maps.map) : maps.map
  const roughnessMap = options.exclusive
    ? cloneDataTexture(maps.roughnessMap)
    : maps.roughnessMap
  const normalMap = options.exclusive
    ? cloneDataTexture(maps.normalMap)
    : maps.normalMap
  const bump = options.normalScale ?? 0.28

  map.repeat.set(repeat, repeat)
  roughnessMap.repeat.set(repeat, repeat)
  normalMap.repeat.set(repeat, repeat)

  return {
    map,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(bump, bump),
    color: options.color ?? 0xffffff,
    roughness: options.roughness ?? 1,
    metalness: options.metalness ?? 0.02,
  }
}

export function createConcreteMaterial(
  maps: SurfaceMaps,
  options?: Parameters<typeof concreteMaterialParameters>[1],
) {
  return new THREE.MeshStandardMaterial(
    concreteMaterialParameters(maps, options),
  )
}
