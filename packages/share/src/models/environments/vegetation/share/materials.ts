import * as THREE from 'three'
import { assets } from '../../../../lib/models/assets'
import { treeMass } from '../../../../textures/terrain/treeMass'

export function treeMassMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: assets.texture('model/treeMass', () => treeMass.create()),
    side: THREE.DoubleSide,
    alphaTest: 0.42,
  })
}
