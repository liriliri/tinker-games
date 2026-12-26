import * as THREE from 'three'
import { assets } from './assets'
import { createHelmet } from './driver/helmet'
import { torso, torsoMap, harness, sleeve, sleeveMap } from './driver/suit'
import { gloves, wristPoint } from './driver/gloves'
import {
  STEERING_WHEEL_SCALE,
  WHEEL_CENTER,
  WHEEL_TILT,
  steeringAngle,
} from './steering/geometry'
import { createSteering } from './steering/controller'
import { controlFabricSurface } from './steering/surfaces'
import type { DetailLevel, CarEntry } from './types'
const UP = new THREE.Vector3(0, 1, 0)
const upperLength = 0.232,
  foreLength = 0.218
function arm(
  side: number,
  detail: DetailLevel,
  suit: THREE.Material,
  body: THREE.Group,
  foreDetail: DetailLevel,
) {
  const upper = new THREE.Mesh(
    assets.geometry('driver/upper/' + detail, () =>
      sleeve(upperLength, false, detail),
    ),
    suit,
  )
  const fore = new THREE.Mesh(
    assets.geometry('driver/fore/' + foreDetail, () =>
      sleeve(foreLength, true, foreDetail),
    ),
    suit,
  )
  body.add(upper, fore)
  const shoulder = new THREE.Vector3(side * 0.157, 0.535, -0.15)
  const target = wristPoint(side)
  // The detailed glove and the sleeve share the same wrist pivot.
  if (foreDetail !== 'high') target.z -= 0.012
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
  return (wheel: THREE.Object3D, cockpitView: boolean) => {
    wrist.copy(target).applyMatrix4(wheel.matrix)
    shoulder.x = side * (cockpitView ? 0.133 : 0.157)
    const reach = axis.subVectors(wrist, shoulder).length()
    axis.divideScalar(reach)
    // Intersect the two arm-length spheres, choosing the elbow below and outside the wrist.
    const along =
      (reach * reach + upperLength ** 2 - foreLength ** 2) / (2 * reach)
    // Select the bend plane before solving. Clamping the resulting elbow
    // would shorten the forearm and stretch the cuff as the wheel turns.
    bend.set(side * (cockpitView ? 0.035 : 0.12), -1, 0)
    bend.addScaledVector(axis, -bend.dot(axis)).normalize()
    elbow
      .copy(shoulder)
      .addScaledVector(axis, along)
      .addScaledVector(
        bend,
        Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)),
      )
    fit(upper, shoulder, elbow, upperLength)
    fit(fore, elbow, wrist, foreLength)
  }
}

export function createRacer(
  entry: CarEntry,
  detail: DetailLevel,
  controlsDetail = detail,
) {
  const high = detail === 'high'
  const root = new THREE.Group(),
    body = new THREE.Group()
  root.name = 'driver'
  const helmet = createHelmet(entry, controlsDetail)
  root.add(body, helmet)
  const fabric = () =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.8,
      side: THREE.DoubleSide,
    })
  const suit = new THREE.MeshStandardMaterial({
    map: torsoMap(entry.team.primary),
    roughness: 0.8,
  })
  const hands = new THREE.Mesh(
    assets.geometry('gloves/' + controlsDetail, () => gloves(controlsDetail)),
    controlsDetail === 'high'
      ? new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.98,
          side: THREE.DoubleSide,
          ...controlFabricSurface(0.45),
        })
      : fabric(),
  )
  hands.name = 'gloves'
  hands.position.copy(WHEEL_CENTER)
  hands.rotation.x = WHEEL_TILT
  hands.scale.setScalar(STEERING_WHEEL_SCALE)
  const trunk = new THREE.Group()
  trunk.scale.set(0.93, 0.8, 0.84)
  trunk.position.set(0, 0.076, -0.045)
  body.add(hands, trunk)
  trunk.add(
    new THREE.Mesh(
      assets.geometry('driver/suit/' + detail, () => torso(detail)),
      suit,
    ),
  )
  if (high)
    trunk.add(
      new THREE.Mesh(
        assets.geometry('driver/harness', harness),
        controlsDetail === 'high' ? fabric() : hands.material,
      ),
    )
  const sleeves = new THREE.MeshStandardMaterial({
    map: sleeveMap(entry.team.primary),
    roughness: 0.83,
    ...(controlsDetail === 'high' ? controlFabricSurface(0.055) : {}),
  })
  const left = arm(-1, detail, sleeves, body, controlsDetail),
    right = arm(1, detail, sleeves, body, controlsDetail)
  let last = NaN
  let cockpitView = false
  function pose(input: number) {
    const turn = THREE.MathUtils.clamp(input, -1, 1)
    // Keep the wheel and wrists clear of the cockpit during large steering inputs.
    hands.rotation.z = steeringAngle(turn * (cockpitView ? 0.58 : 1))
    hands.updateMatrix()
    left(hands, cockpitView)
    right(hands, cockpitView)
    helmet.rotation.y = -turn * 0.22
    helmet.rotation.z = -turn * 0.065
  }
  function steer(input: number) {
    if (last === input) return
    last = input
    pose(input)
  }
  steer(0)
  function setCockpitView(active: boolean) {
    if (active === cockpitView) return
    cockpitView = active
    helmet.visible = !active
    trunk.visible = !active
    pose(last)
  }
  return { root, helmet, body, hands, steer, setCockpitView }
}
export function createDriver(
  entry: CarEntry,
  detail: DetailLevel,
  controlsDetail = detail,
) {
  const racer = createRacer(entry, detail, controlsDetail)
  const {
    root: wheel,
    setGear,
    setDisplayTextures,
  } = createSteering(controlsDetail)
  racer.hands.add(wheel)
  return {
    ...racer,
    wheel,
    setGear,
    setDisplayTextures,
    dispose() {
      const materials = new Set<THREE.Material>()
      racer.root.traverse((o) => {
        if (o instanceof THREE.Mesh) materials.add(o.material)
      })
      for (const material of materials) material.dispose()
    },
  }
}
