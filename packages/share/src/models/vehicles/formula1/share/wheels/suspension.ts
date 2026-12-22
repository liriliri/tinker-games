import * as THREE from 'three'
import { mergeGeometries } from '../../../../../lib/models/geometry'
export function buildUprightGeometry(front: boolean): THREE.BufferGeometry {
  const parts = []
  const main = new THREE.CylinderGeometry(0.058, 0.058, 0.072, 16)
  main.rotateZ(Math.PI / 2)
  parts.push(main)

  const web = new THREE.BoxGeometry(0.048, 0.25, 0.07)
  parts.push(web)

  for (const s of [1, -1]) {
    const clevis = new THREE.BoxGeometry(0.062, 0.058, 0.086)
    clevis.translate(0, s * 0.132, 0)
    parts.push(clevis)
    const pin = new THREE.CylinderGeometry(0.011, 0.011, 0.08, 10)
    pin.rotateX(Math.PI / 2)
    pin.translate(0, s * 0.132, 0)
    parts.push(pin)
  }

  const arm = new THREE.BoxGeometry(0.04, 0.048, 0.075)
  arm.translate(0, -0.03, front ? -0.09 : 0.09)
  parts.push(arm)

  return mergeGeometries(parts)
}

export function buildAeroLinkGeometry(
  chord: number,
  thick: number,
): THREE.BufferGeometry {
  const N = 9
  const ring: number[][] = []
  const yt = (u: number): number =>
    thick *
    (1.4845 * Math.sqrt(u) -
      0.63 * u -
      1.758 * u * u +
      1.4215 * u ** 3 -
      0.5075 * u ** 4)
  for (let i = 0; i < N; i++) {
    const u = 0.5 - 0.5 * Math.cos((i / (N - 1)) * Math.PI)
    ring.push([yt(u), (u - 0.34) * chord])
  }
  for (let i = N - 2; i >= 1; i--) {
    const u = 0.5 - 0.5 * Math.cos((i / (N - 1)) * Math.PI)
    ring.push([-yt(u), (u - 0.34) * chord])
  }

  const M = ring.length
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = []
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < M; i++) {
      pos.push(ring[i][0], r, ring[i][1])
      uv.push(i / M, r)
    }
  }
  for (let i = 0; i < M; i++) {
    const a = i,
      b = (i + 1) % M,
      c = M + i,
      d = M + ((i + 1) % M)
    idx.push(a, c, b, b, c, d)
  }
  const base = pos.length / 3
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < M; i++) {
      pos.push(ring[i][0], r, ring[i][1])
      uv.push(0.5, 0.5)
    }
  }
  for (let r = 0; r < 2; r++) {
    const o = base + r * M
    for (let i = 1; i < M - 1; i++) {
      if (r === 0) idx.push(o, o + i + 1, o + i)
      else idx.push(o, o + i, o + i + 1)
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export const _a = new THREE.Vector3()
export const _b = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _side = new THREE.Vector3()
const _chord = new THREE.Vector3()
const _m = new THREE.Matrix4()
export const _up = new THREE.Vector3(0, 1, 0)
const _flow = new THREE.Vector3(0, 0, -1) // car-local airflow direction

// Keep the aerofoil chord aligned with airflow as the suspension moves.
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
