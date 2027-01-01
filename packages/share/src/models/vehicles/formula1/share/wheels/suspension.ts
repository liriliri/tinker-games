import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from '../../../../../lib/models/geometry'
export function buildUprightGeometry(front: boolean): THREE.BufferGeometry {
  const parts = []
  const main = new THREE.CylinderGeometry(0.058, 0.058, 0.072, 16)
  main.rotateZ(Math.PI / 2)
  parts.push(main)

  const web = new RoundedBoxGeometry(0.048, 0.25, 0.07, 2, 0.008)
  parts.push(web)

  for (const s of [1, -1]) {
    const clevis = new RoundedBoxGeometry(0.062, 0.058, 0.086, 2, 0.008)
    clevis.translate(0, s * 0.132, 0)
    parts.push(clevis)
    const pin = new THREE.CylinderGeometry(0.011, 0.011, 0.096, 12)
    pin.rotateX(Math.PI / 2)
    pin.translate(0, s * 0.132, 0)
    parts.push(pin)
  }

  const arm = new RoundedBoxGeometry(0.04, 0.048, 0.075, 2, 0.007)
  arm.translate(0, -0.03, front ? -0.09 : 0.09)
  parts.push(arm)

  return mergeGeometries(parts)
}

export function buildLinkRodGeometry(
  chord: number,
  thickness: number,
): THREE.BufferGeometry {
  // Turned shoulders transition from the narrow pickups into the main shank.
  const profile = [
    [0, 0],
    [0.29, 0],
    [0.34, 0.03],
    [0.34, 0.1],
    [0.46, 0.16],
    [0.5, 0.22],
    [0.5, 0.78],
    [0.46, 0.84],
    [0.34, 0.9],
    [0.34, 0.97],
    [0.29, 1],
    [0, 1],
  ].map(([radius, along]) => new THREE.Vector2(radius, along))
  return new THREE.LatheGeometry(profile, 16).scale(
    thickness * 1.2,
    1,
    chord * 0.55,
  )
}

export const _a = new THREE.Vector3()
export const _b = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _side = new THREE.Vector3()
const _chord = new THREE.Vector3()
const _m = new THREE.Matrix4()
export const _up = new THREE.Vector3(0, 1, 0)
const _flow = new THREE.Vector3(0, 0, -1) // car-local airflow direction

// Keep the wider axis of the rod aligned with airflow as the suspension moves.
export function orientLink(
  mesh: THREE.Object3D,
  from: THREE.Vector3,
  to: THREE.Vector3,
): void {
  _dir.subVectors(to, from)
  const len = _dir.length() || 1e-4
  _dir.divideScalar(len)
  _chord.copy(_flow).addScaledVector(_dir, -_flow.dot(_dir))
  if (_chord.lengthSq() < 1e-6)
    _chord.set(1, 0, 0).addScaledVector(_dir, -_dir.x)
  _chord.normalize()
  _side.crossVectors(_dir, _chord).normalize()
  _m.makeBasis(_side, _dir, _chord)
  mesh.position.copy(from)
  mesh.quaternion.setFromRotationMatrix(_m)
  mesh.scale.set(1, len, 1)
}
