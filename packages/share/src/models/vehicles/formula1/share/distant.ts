import * as THREE from 'three'
import { Kit } from '../../../../lib/models/kit'
import { assets } from './assets'
import {
  AXLE_FRONT_Z,
  AXLE_REAR_Z,
  TRACK_FRONT,
  TRACK_REAR,
  RW_MAIN_Y,
} from './chassis/spec'
import type { Team } from './types'

/** A single rigid mesh for distant cars, in the same local frame as CarModel. */
export function createDistantCar(team: Team) {
  const colour = team.primary
  const dark = 0x17181d
  const key = [colour, team.secondary, team.accent].join('/')
  const geometry = assets.geometry('formula/distant/' + key, () => {
    const k = new Kit()
    k.box(1.54, 0.08, 3.2, { y: 0.11, z: 0.43, colour: dark })
    k.box(0.48, 0.38, 2.76, { y: 0.36, z: -0.36, colour })
    k.box(0.27, 0.16, 1.56, { y: 0.29, z: -2.4, rx: -0.17, colour })
    k.box(1.82, 0.1, 0.48, { y: 0.12, z: -2.92, colour: dark })
    k.box(0.46, 0.45, 1.52, { y: 0.66, z: 0.95, rx: 0.29, colour })
    k.box(0.32, 0.21, 0.45, { y: 0.93, z: 0.53, colour: team.secondary })
    k.cyl(0.17, 0.28, 8, { y: 0.68, z: -0.08, colour: team.accent })
    k.box(0.09, 0.66, 0.16, { y: 0.47, z: 2.26, colour: dark })
    k.box(1.04, 0.18, 0.37, { y: RW_MAIN_Y, z: 2.27, colour: team.secondary })
    for (const side of [-1, 1]) {
      k.box(0.52, 0.44, 1.84, { x: side * 0.48, y: 0.37, z: 0.28, colour })
      k.box(0.46, 0.13, 1.76, {
        x: side * 0.5,
        y: 0.46,
        z: 0.28,
        colour: team.secondary,
      })
      k.box(0.05, 0.38, 0.49, { x: side * 0.52, y: 0.76, z: 2.27, colour })
      k.box(0.04, 0.22, 0.49, { x: side * 0.9, y: 0.16, z: -2.92, colour })
      for (const front of [true, false]) {
        const z = front ? AXLE_FRONT_Z : AXLE_REAR_Z
        const x = (side * (front ? TRACK_FRONT : TRACK_REAR)) / 2
        k.cyl(0.36, front ? 0.31 : 0.39, 12, {
          x,
          y: 0.35,
          z,
          rz: Math.PI / 2,
          colour: dark,
        })
        k.box(0.72, 0.065, 0.15, { x: x / 2, y: 0.34, z, colour: dark })
      }
    }
    return k.build()
  })
  const material = assets.material(
    'formula/distant',
    () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
  )
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'distantCar'
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
