import type { SteelMaps } from 'tinker-share/textures/materials/steel'
import * as THREE from 'three'
import { STEEL_SIZE } from '../../constants'

export function createSteelGeometry() {
  return new THREE.BoxGeometry(STEEL_SIZE * 0.96, 0.38, STEEL_SIZE * 0.96)
}

/** Keep instanceColor near-white so baked rivets / wear stay readable. */
export function createSteelMaterial(maps: SteelMaps) {
  return new THREE.MeshStandardMaterial({
    map: maps.map,
    roughnessMap: maps.roughnessMap,
    metalnessMap: maps.metalnessMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: 0xffffff,
    roughness: 1,
    metalness: 1,
  })
}
