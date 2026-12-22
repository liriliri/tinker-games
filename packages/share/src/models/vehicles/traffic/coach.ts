import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import models from './models'
import { propDefinition } from '../../../lib/models/definition'
export function coachGeometry() {
  const k = new Kit(0.35)
  k.box(2.55, 2.35, 12.0, { y: 1.85 })
  k.box(2.58, 0.9, 9.6, { y: 2.35, z: -0.6, colour: 0x39434a }) // window band
  k.box(2.3, 0.9, 0.1, { y: 2.35, z: -5.95, colour: 0x2f3a42 }) // screen
  k.box(2.62, 0.16, 12.1, { y: 3.02, colour: 0xd6dad6 })
  for (const z of [-4.2, 3.4, 4.6]) {
    k.cyl(0.5, 0.28, 10, {
      x: -1.15,
      y: 0.5,
      z,
      rz: Math.PI / 2,
      colour: 0x1a1c1e,
    })
    k.cyl(0.5, 0.28, 10, {
      x: 1.15,
      y: 0.5,
      z,
      rz: Math.PI / 2,
      colour: 0x1a1c1e,
    })
  }
  return k.build()
}
export const coach = propDefinition(models.coach, {
  geometryKey: 'model/coach',
  materialKey: 'model/coach',
  build: coachGeometry,
  surface: () =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.12,
    }),
})
