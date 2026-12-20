import type { SurfaceMaps } from 'tinker-share/textures/share/texture'
import * as THREE from 'three'

/** One transparent decal plane; maps are shared across crater instances. */
export function createCraterMaterial(maps: SurfaceMaps) {
  return new THREE.MeshStandardMaterial({
    map: maps.map,
    roughnessMap: maps.roughnessMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    color: 0xffffff,
    roughness: 1,
    metalness: 0.02,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
}
