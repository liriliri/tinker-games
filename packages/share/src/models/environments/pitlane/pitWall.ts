import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { mapsToMaterial } from '../../../lib/textures/surface'

import models from './models'
import { defineProp } from '../../defineModel'
import { concreteMaps } from '../../../lib/models/surfaces'

export function pitWallGeometry(): THREE.BufferGeometry {
  const width = 6.1
  const bodyHeight = 1.045
  const capHeight = 0.13
  return new Kit()
    .box(width, bodyHeight, 0.44, { y: bodyHeight / 2, colour: 0xe4e7ea })
    .box(width, capHeight, 0.54, {
      y: bodyHeight + capHeight / 2,
      colour: 0xbfc4c9,
    })
    .projectBoxUVs(width)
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
export const pitWall = defineProp(models.pitWall, {
  geometryKey: 'env/pitwall',
  materialKey: 'env/pitwall',
  build: pitWallGeometry,
  surface: pitWallMaterial,
})
