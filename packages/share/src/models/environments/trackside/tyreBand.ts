import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'

export function tyreBandGeometry(): THREE.BufferGeometry {
  return new Kit(1.0)
    .cyl(0.378, 0.145, 12, { y: 0.585, colour: 0xffffff })
    .build()
}

export function tyreBandMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.55,
  })
}

/** Staged tyre band — a single tyre carried around the lap. */
export const tyreBand = propDefinition(models.tyreBand, {
  geometryKey: 'env/tyreband',
  materialKey: 'env/tyrebandMat',
  build: tyreBandGeometry,
  surface: tyreBandMaterial,
})
