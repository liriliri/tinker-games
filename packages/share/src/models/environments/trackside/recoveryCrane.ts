import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { mapsToMaterial } from '../../../lib/textures/surface'
import { railMaps } from '../../../lib/models/surfaces'
import { defineProp } from '../../defineModel'
import models from './models'

function addBeam(
  k: Kit,
  a: THREE.Vector3,
  b: THREE.Vector3,
  width: number,
  depth: number,
  colour: number,
) {
  const span = b.clone().sub(a)
  const len = span.length()
  const g = new THREE.BoxGeometry(width, len, depth)
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      span.normalize(),
    ),
  )
  const mid = a.clone().add(b).multiplyScalar(0.5)
  k.add(g, { x: mid.x, y: mid.y, z: mid.z, colour, dispose: true })
}

function addRod(
  k: Kit,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  colour: number,
) {
  const span = b.clone().sub(a)
  const len = span.length()
  const g = new THREE.CylinderGeometry(radius, radius, len, 6)
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      span.normalize(),
    ),
  )
  const mid = a.clone().add(b).multiplyScalar(0.5)
  k.add(g, { x: mid.x, y: mid.y, z: mid.z, colour, dispose: true })
}

/**
 * Heavy trackside recovery crane inspired by f1-rain-race:
 * outrigger chassis, twin-wheel axles, cab, telescoping boom with hydraulic
 * cylinder, twin hoist cables, hook block, and aviation warning beacon.
 */
export function recoveryCraneGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.4)
  const bodyYellow = 0xd6a622
  const darkSteel = 0x3b4248
  const tyre = 0x1a1e22
  const glass = 0x254151
  const boomGrey = 0x6f767c
  const beaconRed = 0xe83b2c

  // Lower chassis bed and upper yellow carrier deck.
  k.box(5.0, 1.15, 10.6, { y: 0.72, colour: darkSteel })
  k.box(3.4, 1.1, 9.6, { y: 1.5, colour: bodyYellow })

  // Four deployed outriggers and grounding pads.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      k.box(2.3, 0.36, 0.5, { x: sx * 2.0, y: 0.9, z: sz * 3.8, colour: darkSteel })
      k.box(0.68, 1.12, 0.68, { x: sx * 3.0, y: 0.56, z: sz * 3.8, colour: tyre })
    }
  }

  // Side tyres resting on the ground plane.
  for (const sx of [-1, 1]) {
    for (const z of [-2.8, 0.2, 2.9]) {
      k.cyl(0.62, 0.44, 10, {
        x: sx * 2.48,
        y: 0.62,
        z,
        rz: Math.PI / 2,
        colour: tyre,
      })
    }
  }

  // Front engine cowl and elevated operator cab with glazing.
  k.box(3.44, 1.08, 3.3, { y: 2.24, z: 2.45, colour: darkSteel })
  k.box(3.46, 0.26, 3.34, { y: 2.58, z: 2.45, colour: bodyYellow })
  k.box(1.36, 2.12, 2.38, { x: -1.28, y: 2.75, z: -1.2, colour: bodyYellow })
  k.box(1.4, 1.18, 2.42, { x: -1.28, y: 3.08, z: -1.22, colour: glass })

  // Telescoping multi-stage boom angled up and forward over the barrier.
  const boomY = 18.5
  const boomReach = 12.5
  const pt = (t: number) =>
    new THREE.Vector3(0, 2.2 + t * boomY, 1.0 - t * boomReach)

  addBeam(k, pt(0), pt(0.48), 1.16, 1.48, bodyYellow)
  addBeam(k, pt(0.46), pt(0.81), 0.9, 1.12, darkSteel)
  addBeam(k, pt(0.8), pt(1.0), 0.68, 0.78, boomGrey)

  // Hydraulic lift cylinder bracing the lower boom section.
  addRod(k, new THREE.Vector3(0, 1.3, -3.2), pt(0.39), 0.24, darkSteel)

  // Boom head sheave block and twin steel hoist cables down to hook block.
  const tip = pt(1.0)
  k.box(0.95, 1.24, 1.56, { x: tip.x, y: tip.y, z: tip.z, colour: bodyYellow })
  const hookY = boomY * 0.44
  const cableZ = tip.z - 0.52
  for (const sx of [-0.17, 0.17]) {
    addRod(
      k,
      new THREE.Vector3(sx, tip.y, cableZ),
      new THREE.Vector3(sx * 0.75, hookY, cableZ),
      0.045,
      tyre,
    )
  }
  k.box(0.5, 0.84, 0.56, { y: hookY, z: cableZ, colour: bodyYellow })
  k.box(0.22, 0.34, 0.22, { y: hookY - 0.5, z: cableZ, colour: tyre })

  // Aviation warning beacon crowning the boom head.
  k.cyl(0.11, 0.24, 8, { x: tip.x, y: tip.y + 0.74, z: tip.z, colour: beaconRed })

  return k.build()
}

export function recoveryCraneMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(railMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.66,
    metalness: 0.25,
    envMapIntensity: 0.9,
  })
}

/** Heavy trackside recovery crane positioned outside barrier openings. */
export const recoveryCrane = defineProp(models.recoveryCrane, {
  geometryKey: 'env/recoveryCrane',
  materialKey: 'env/recoveryCraneMat',
  build: recoveryCraneGeometry,
  surface: recoveryCraneMaterial,
})
