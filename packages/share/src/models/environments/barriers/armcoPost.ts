import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { defineProp, type PropSpec } from '../../defineModel'

export const ARMCO_POST_HEIGHT = 1.24

export function armcoPostGeometry(
  detail: 'high' | 'low' = 'high',
): THREE.BufferGeometry {
  const post = new Kit(0.8)
    .box(0.15, ARMCO_POST_HEIGHT, 0.075, {
      y: ARMCO_POST_HEIGHT / 2,
      colour: 0x6e747a,
    })
  if (detail === 'low') return post.build()
  return post
    .box(0.055, 1.16, 0.075, { y: 0.6, z: -0.075, colour: 0x5a6066 })
    .box(0.13, 0.24, 0.09, { y: 0.72, z: 0.08, colour: 0x878d93 })
    .box(0.1, 0.1, 0.06, { y: 0.44, z: 0.075, colour: 0x878d93 })
    .build()
}

export function armcoPostMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x9aa0a6,
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.85,
    envMapIntensity: 0.55,
  })
}

export const armcoPostSpec = {
  geometryKey: 'env/railpost',
  materialKey: 'env/railpost',
  build: () => armcoPostGeometry(),
  surface: armcoPostMaterial,
} satisfies PropSpec

/** Armco line post — 150 mm channel section standing behind the beam with a blockout spacer and the bolt boss. */
export const armcoPost = defineProp(models.armcoPost, armcoPostSpec)
