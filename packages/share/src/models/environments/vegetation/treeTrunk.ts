import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'
import models from './models'
import { propDefinition } from '../../share/definition'
export function treeTrunkGeometry(compact = false) {
  if (compact)
    return new Kit(0.7).cyl(0.17, 4.5, 4, { y: 2.25, r2: 0.35 }).build()
  return new Kit(0.7)
    .cyl(0.17, 3.9, 6, { y: 1.95, r2: 0.35 })
    .cyl(0.1, 1.9, 5, { y: 4.3, x: 0.36, rz: -0.42, r2: 0.16 })
    .cyl(0.1, 1.9, 5, { y: 4.2, x: -0.34, rz: 0.45, r2: 0.16 })
    .build()
}
export const treeTrunk = propDefinition(models.treeTrunk, {
  geometryKey: 'model/treeTrunk',
  materialKey: 'model/treeTrunk',
  build: () => treeTrunkGeometry(),
  surface: () =>
    new THREE.MeshStandardMaterial({ color: 0x4a3a2c, vertexColors: true }),
})
