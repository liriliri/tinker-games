import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { mapsToMaterial } from '../../../lib/textures/surface'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'
import { concreteMaps } from '../../../lib/models/surfaces'

/** Pit wall — the barrier between the pit lane and the working area. */
export function pitWallGeometry(): THREE.BufferGeometry {
  return new Kit(0.5)
    .box(6.1, 1.06, 0.44, { y: 0.53, colour: 0xe4e7ea })
    .box(6.1, 0.13, 0.54, { y: 1.11, colour: 0xbfc4c9 })
    .build()
}

export function pitWallMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(concreteMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.8,
    metalness: 0,
    envMapIntensity: 0.8,
  })
}

/** Pit wall — the barrier between the pit lane and the working area. */
export const pitWall = propDefinition(models.pitWall, {
  geometryKey: 'env/pitwall',
  materialKey: 'env/pitwall',
  build: pitWallGeometry,
  surface: pitWallMaterial,
})
