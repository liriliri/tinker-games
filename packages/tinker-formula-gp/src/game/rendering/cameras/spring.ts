/** Hand-held noise, closed-form damped springs, and the per-mode solver state the camera rig integrates. */

import * as THREE from 'three'
import { wrapAngle } from '../../../lib/util'

/** Deterministic C1 value noise for hand-held float. */
function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123
  return s - Math.floor(s)
}
function vnoise(x: number): number {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  return (hash1(i) * (1 - u) + hash1(i + 1) * u) * 2 - 1
}
export function fbm1(x: number): number {
  return vnoise(x) * 0.72 + vnoise(x * 2.17 + 19.3) * 0.28
}

// Closed-form damped-spring integrator: unconditionally stable and frame-rate
// independent.
const _sp: [number, number] = [0, 0]
function solveSpring(
  x0: number,
  v0: number,
  k: number,
  dt: number,
  zeta: number,
): [number, number] {
  const w = Math.sqrt(k)
  if (zeta >= 0.9999) {
    const e = Math.exp(-w * dt)
    const c = v0 + w * x0
    _sp[0] = (x0 + c * dt) * e
    _sp[1] = (v0 - dt * w * c) * e
  } else {
    const a = zeta * w
    const wd = w * Math.sqrt(1 - zeta * zeta)
    const e = Math.exp(-a * dt)
    const cs = Math.cos(wd * dt),
      sn = Math.sin(wd * dt)
    const B = (v0 + a * x0) / wd
    _sp[0] = e * (x0 * cs + B * sn)
    _sp[1] = e * (v0 * cs - (a * B + wd * x0) * sn)
  }
  return _sp
}

/** Scalar damped spring with velocity feed-forward. */
class Spring1 {
  x: number
  v: number
  constructor(x = 0) {
    this.x = x
    this.v = 0
  }
  set(x: number, v = 0): number {
    this.x = x
    this.v = v
    return x
  }
  step(to: number, k: number, dt: number, ffv = 0, zeta = 1): number {
    // Solve in the target's frame: omitting ffv*dt from the initial error
    // double-counts feed-forward.
    const r = solveSpring(this.x - to + ffv * dt, this.v - ffv, k, dt, zeta)
    this.x = r[0] + to
    this.v = r[1] + ffv
    return this.x
  }
}

class SpringAngle extends Spring1 {
  set(x: number, v = 0): number {
    return super.set(wrapAngle(x), v)
  }
  step(to: number, k: number, dt: number, ffv = 0, zeta = 1): number {
    this.x = to + wrapAngle(this.x - to)
    return super.step(to, k, dt, ffv, zeta)
  }
}

/** Vector spring with independent horizontal / vertical stiffness. */
class Spring3 {
  x: THREE.Vector3
  v: THREE.Vector3
  constructor() {
    this.x = new THREE.Vector3()
    this.v = new THREE.Vector3()
  }
  set(to: THREE.Vector3, vel?: THREE.Vector3 | null): void {
    this.x.copy(to)
    if (vel) this.v.copy(vel)
    else this.v.set(0, 0, 0)
  }
  step(
    to: THREE.Vector3,
    kh: number,
    kv: number,
    dt: number,
    ffv?: THREE.Vector3 | null,
  ): THREE.Vector3 {
    const fx = ffv ? ffv.x : 0,
      fy = ffv ? ffv.y : 0,
      fz = ffv ? ffv.z : 0
    let r = solveSpring(this.x.x - to.x + fx * dt, this.v.x - fx, kh, dt, 1)
    this.x.x = r[0] + to.x
    this.v.x = r[1] + fx
    r = solveSpring(this.x.y - to.y + fy * dt, this.v.y - fy, kv, dt, 1)
    this.x.y = r[0] + to.y
    this.v.y = r[1] + fy
    r = solveSpring(this.x.z - to.z + fz * dt, this.v.z - fz, kh, dt, 1)
    this.x.z = r[0] + to.z
    this.v.z = r[1] + fz
    return this.x
  }
}

/** direction(yaw) with the project's convention: forward = (-sin, 0, -cos). */
export function yawDir(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw))
}
export class SolverState {
  ready: boolean
  yaw: SpringAngle
  pitch: Spring1
  aux: SpringAngle
  fovS: Spring1
  body: Spring3
  lookS: Spring3
  head: Spring3
  prevYaw: number
  prevCarPosition: THREE.Vector3
  carMoved: boolean

  constructor(fov: number) {
    this.ready = false
    this.yaw = new SpringAngle()
    this.pitch = new Spring1()
    this.aux = new SpringAngle()
    this.fovS = new Spring1(fov)
    this.body = new Spring3()
    this.lookS = new Spring3()
    this.head = new Spring3()
    this.prevYaw = 0
    this.prevCarPosition = new THREE.Vector3()
    this.carMoved = false
  }
}

export class Pose {
  pos: THREE.Vector3
  look: THREE.Vector3
  up: THREE.Vector3
  fov: number
  roll: number
  focus: number
  shakeScale: number

  constructor() {
    this.pos = new THREE.Vector3()
    this.look = new THREE.Vector3()
    this.up = new THREE.Vector3(0, 1, 0)
    this.fov = 60
    this.roll = 0
    this.focus = 10
    this.shakeScale = 1
  }

  copy(o: Pose): this {
    this.pos.copy(o.pos)
    this.look.copy(o.look)
    this.up.copy(o.up)
    this.fov = o.fov
    this.roll = o.roll
    this.focus = o.focus
    this.shakeScale = o.shakeScale
    return this
  }
}
