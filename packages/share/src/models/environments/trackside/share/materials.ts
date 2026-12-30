import * as THREE from 'three'

import { mapsToMaterial } from '../../../../lib/textures/surface'
import { concreteMaps, railMaps } from '../../../../lib/models/surfaces'

/** Tower material — galvanised tube for the camera masts. */
export function towerMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(railMaps()),
    vertexColors: true,
    color: 0xc8ccd0,
    roughness: 0.82,
    metalness: 0.8,
    envMapIntensity: 1.15,
  })
}

/** Furniture material — concrete for signs, cabins and trackside clutter. */
export function furnitureMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(concreteMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 0.7,
  })
}
