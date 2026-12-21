import * as THREE from 'three'
import { assets } from './assets'
import { createHelmet } from './driver/helmet'
import { torso, torsoMap, harness, sleeve, sleeveMap } from './driver/suit'
import { gloves, wristPoint } from './driver/gloves'
import { WHEEL_CENTER, WHEEL_TILT, steeringAngle } from './steering/geometry'
import { createSteering } from './steering/controller'
import type { DetailLevel, CarEntry } from './types'
const UP = new THREE.Vector3(0, 1, 0)
const upperLength = 0.222,
  foreLength = 0.218
function arm(
  side: number,
  detail: DetailLevel,
  suit: THREE.Material,
  group: THREE.Group,
) {
  const upper = new THREE.Mesh(
    assets.geometry('driver/upper/' + detail, () =>
      sleeve(upperLength, false, detail),
    ),
    suit,
  )
  const fore = new THREE.Mesh(
    assets.geometry('driver/fore/' + detail, () =>
      sleeve(foreLength, true, detail),
    ),
    suit,
  )
  group.add(upper, fore)
  const shoulder = new THREE.Vector3(side * 0.148, 0.54, -0.146)
  const target = wristPoint(side)
  const wrist = new THREE.Vector3(),
    elbow = new THREE.Vector3(),
    axis = new THREE.Vector3(),
    bend = new THREE.Vector3()
  function fit(
    mesh: THREE.Mesh,
    a: THREE.Vector3,
    b: THREE.Vector3,
    length: number,
  ) {
    mesh.position.lerpVectors(a, b, 0.5)
    const distance = axis.subVectors(b, a).length()
    mesh.scale.y = distance / length
    mesh.quaternion.setFromUnitVectors(UP, axis.divideScalar(distance))
  }
  return (wheel: THREE.Object3D) => {
    wrist.copy(target).applyMatrix4(wheel.matrix)
    const reach = axis.subVectors(wrist, shoulder).length()
    axis.divideScalar(reach)
    // Intersect the two arm-length spheres, choosing the elbow below and outside the wrist.
    const along =
      (reach * reach + upperLength ** 2 - foreLength ** 2) / (2 * reach)
    bend.set(side * 0.22, -1, 0)
    bend.addScaledVector(axis, -bend.dot(axis)).normalize()
    elbow
      .copy(shoulder)
      .addScaledVector(axis, along)
      .addScaledVector(
        bend,
        Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)),
      )
    elbow.x = side * THREE.MathUtils.clamp(side * elbow.x, 0.157, 0.177)
    fit(upper, shoulder, elbow, upperLength)
    fit(fore, elbow, wrist, foreLength)
  }
}

export function createRacer(entry: CarEntry, detail: DetailLevel) {
  const high = detail === 'high'
  const root = new THREE.Group(),
    body = new THREE.Group()
  root.name = 'driver'
  const helmet = createHelmet(entry, detail)
  root.add(body, helmet)
  const fabric = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.8,
    side: THREE.DoubleSide,
  })
  const suit = new THREE.MeshStandardMaterial({
    map: torsoMap(entry.team.primary),
    roughness: 0.8,
  })
  const hands = new THREE.Mesh(
    assets.geometry('gloves/' + detail, () => gloves(detail)),
    fabric,
  )
  hands.name = 'gloves'
  hands.position.copy(WHEEL_CENTER)
  hands.rotation.x = WHEEL_TILT
  const trunk = new THREE.Group()
  trunk.scale.set(0.89, 0.8, 0.84)
  trunk.position.set(0, 0.084, -0.045)
  body.add(hands, trunk)
  trunk.add(
    new THREE.Mesh(
      assets.geometry('driver/suit/' + detail, () => torso(detail)),
      suit,
    ),
  )
  if (high)
    trunk.add(
      new THREE.Mesh(assets.geometry('driver/harness', harness), fabric),
    )
  const sleeves = new THREE.MeshStandardMaterial({
    map: sleeveMap(entry.team.primary),
    roughness: 0.83,
  })
  const left = arm(-1, detail, sleeves, body),
    right = arm(1, detail, sleeves, body)
  let last = NaN
  function steer(input: number) {
    if (last === input) return
    last = input
    const turn = THREE.MathUtils.clamp(input, -1, 1)
    hands.rotation.z = steeringAngle(turn)
    hands.updateMatrix()
    left(hands)
    right(hands)
    helmet.rotation.y = -turn * 0.22
    helmet.rotation.z = -turn * 0.065
  }
  steer(0)
  return { root, helmet, body, hands, steer }
}
export function createDriver(entry: CarEntry, detail: DetailLevel) {
  const racer = createRacer(entry, detail)
  const { root: wheel, setGear } = createSteering(detail)
  racer.hands.add(wheel)
  return {
    ...racer,
    wheel,
    setGear,
    dispose() {
      const materials = new Set<THREE.Material>()
      racer.root.traverse((o) => {
        if (o instanceof THREE.Mesh) materials.add(o.material)
      })
      for (const material of materials) material.dispose()
    },
  }
}
