import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import models from './models'
import { propDefinition } from '../../../lib/models/definition'
export function parkedCarGeometry() {
  const k = new Kit(0.5)
  k.box(1.78, 0.62, 4.28, { y: 0.66 }) // body
  k.box(1.66, 0.52, 2.35, { y: 1.2, z: 0.1, colour: 0x5c6469 }) // glass house
  k.box(1.72, 0.1, 2.1, { y: 1.46, z: 0.1, colour: 0xdadedb }) // roof highlight
  for (const [x, z] of [
    [-0.82, -1.42],
    [0.82, -1.42],
    [-0.82, 1.42],
    [0.82, 1.42],
  ]) {
    k.cyl(0.31, 0.2, 8, { x, y: 0.31, z, rz: Math.PI / 2, colour: 0x1c1e20 })
  }
  return k.build()
}
export const parkedCar = propDefinition(models.parkedCar, {
  geometryKey: 'model/parkedCar',
  materialKey: 'model/parkedCar',
  build: parkedCarGeometry,
  surface: () =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.12,
    }),
})
