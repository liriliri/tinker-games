import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { defineProp, type PropSpec } from '../../defineModel'

const HEAD = { height: 1.42, depth: 0.065, y: 5.28, z: -0.3, rx: -0.46 }
export const DEBRIS_FENCE_POST_HEIGHT =
  HEAD.y +
  (HEAD.height * Math.cos(HEAD.rx) - HEAD.depth * Math.sin(HEAD.rx)) / 2
export const DEBRIS_FENCE_CLEATS = { heights: [2.6, 4.1], z: 0.14, depth: 0.3 }

export function debrisFencePostGeometry(compact = false): THREE.BufferGeometry {
  const mast = new Kit(0.6)
    .box(0.09, 4.62, 0.075, { y: 2.31 }) // mast
    .box(0.075, HEAD.height, HEAD.depth, HEAD) // cranked head
  if (compact) return mast.build()
  const stayTop = 1.44
  const stayFootY = 0.08
  const stayFootZ = 0.64
  const stayRise = stayTop - stayFootY
  mast
    .box(0.2, 0.06, 0.09, { y: 4.58, colour: 0xb4b8bc }) // head bracket
    .box(0.26, 0.16, 0.26, { y: 0.08, colour: 0x9a9d9f }) // base plate
    .box(0.055, Math.hypot(stayRise, stayFootZ), 0.055, {
      y: (stayTop + stayFootY) / 2,
      z: stayFootZ / 2,
      rx: -Math.atan2(stayFootZ, stayRise),
    })
    .box(0.18, stayFootY, 0.18, {
      y: stayFootY / 2,
      z: stayFootZ,
      colour: 0x9a9d9f,
    })
  const { heights, z, depth } = DEBRIS_FENCE_CLEATS
  for (const y of heights) mast.box(0.045, 0.045, depth, { y, z })
  return mast.build()
}

function debrisFencePostMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x5c6268,
    vertexColors: true,
    roughness: 0.66,
    metalness: 0.75,
    envMapIntensity: 0.55,
  })
}

export const debrisFencePostSpec = {
  geometryKey: 'env/fencepost',
  materialKey: 'env/fencepost',
  build: () => debrisFencePostGeometry(),
  surface: debrisFencePostMaterial,
} satisfies PropSpec

/** Debris-fence line post — 90 mm galvanised RHS with a cranked head. */
export const debrisFencePost = defineProp(
  models.debrisFencePost,
  debrisFencePostSpec,
)
