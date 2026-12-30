/** Camera rig: spring-based solvers for chase and onboard views. */
import * as THREE from 'three'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import type {
  CameraCircuit,
  CameraMounts,
  CameraRigOptions,
  ChaseTunables,
  CockpitTunables,
  FollowTarget,
} from './types'
import { CockpitInterior } from './cockpit'

const _fwd = new THREE.Vector3()
const _right = new THREE.Vector3()
const _carUp = new THREE.Vector3()
const _pos = new THREE.Vector3()
const _look = new THREE.Vector3()
const _tmp = new THREE.Vector3()
const _tmp2 = new THREE.Vector3()
const _dirA = new THREE.Vector3()
const _dirB = new THREE.Vector3()
const _dirC = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _basis = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)

const CAMERA_MODES = [
  'highChase',
  'chase',
  'helmet',
  'cockpit',
  'bumper',
] as const

/** Director-only shots: never part of the manual camera cycle. */
export const DIRECTOR_MODES = ['side', 'front', 'rear', 'trackside'] as const

type CameraMode =
  (typeof CAMERA_MODES)[number] | (typeof DIRECTOR_MODES)[number]

const CAMERA_MODE_LOOKUP: readonly string[] = [
  ...CAMERA_MODES,
  ...DIRECTOR_MODES,
]
const COCKPIT_NEAR = 0.055

/** Car-local mount points. Ground plane under the CoG is the origin, -Z fwd. */
const MOUNTS = {
  // Visor eye line, below the front Halo hoop.
  cockpitEye: new THREE.Vector3(0, 0.695, -0.18),
  // Centered on top of the driver just ahead of the airbox lip, looking down
  // over the halo with the helmet crown centered at the bottom of the frame.
  helmet: new THREE.Vector3(0, 1.04, -0.038),
  // Mount the camera above the nose, clear of the body across car kits.
  bumper: new THREE.Vector3(0.0, 0.72, -2.6),
  // Chase subject anchor: y is the height the lens aims at, not the car's.
  chaseFocus: new THREE.Vector3(0.0, 0.86, 0.15),
}

const TAU = Math.PI * 2

function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU
  if (a < 0) a += TAU
  return a - Math.PI
}

function smootherstep(t: number): number {
  t = clamp(t, 0, 1)
  return t * t * t * (t * (t * 6 - 15) + 10)
}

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
function fbm1(x: number): number {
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
function yawDir(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw))
}
class SolverState {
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

class Pose {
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

export class CameraRig {
  camera: THREE.PerspectiveCamera
  private readonly defaultNear: number
  circuit: CameraCircuit | null
  private readonly barrierLimit: ((s: number, side: number) => number) | null
  topSpeed: number
  mode: CameraMode
  prevMode: CameraMode
  target: FollowTarget | null

  /** Final blended pose — `position`/`lookAt` are kept for compatibility. */
  position: THREE.Vector3
  lookAt: THREE.Vector3

  baseFov: number
  fov: number
  roll: number
  focusDistance: number
  time: number
  needsSnap: boolean

  // Per-rig mount copies let a game move the seat without mutating shared
  // `MOUNTS`.
  mounts: CameraMounts

  // Cockpit pitch is the only absolute framing number here because cockpit
  // geometry is fixed.
  cockpit: CockpitTunables
  interior: CockpitInterior | null

  // At 6.4 m a 2 m car fills 24% of frame width only at ~41 deg vertical FOV,
  // so chase ramps stay within 0.40..0.45. Vertical framing is a constraint
  // pair, not an offset.
  chase: ChaseTunables
  highChase: ChaseTunables

  transitionTime: number
  _blend: number
  _blendRate: number

  roadShake: number
  _suspPrev: Float32Array | null
  _suspRate: number

  _states: Map<CameraMode, SolverState>
  _poseA: Pose
  _poseB: Pose
  _pose: Pose

  lookBack = false

  declare _carYaw: number
  declare _carPitch: number
  declare _carRoll: number

  constructor(
    camera: THREE.PerspectiveCamera,
    { circuit, barrierLimit, topSpeed = 95 }: CameraRigOptions = {},
  ) {
    this.camera = camera
    this.defaultNear = camera.near
    this.circuit = circuit ?? null
    this.barrierLimit = barrierLimit ?? null
    this.topSpeed = topSpeed
    this.mode = 'chase'
    this.prevMode = 'chase'
    this.target = null

    this.position = new THREE.Vector3()
    this.lookAt = new THREE.Vector3()

    this.baseFov = 62
    this.fov = 62
    this.roll = 0
    this.focusDistance = 10
    this.time = 0
    this.needsSnap = true

    this.mounts = {
      cockpitEye: MOUNTS.cockpitEye.clone(),
      helmet: MOUNTS.helmet.clone(),
      bumper: MOUNTS.bumper.clone(),
      chaseFocus: MOUNTS.chaseFocus.clone(),
    }

    this.cockpit = {
      fov: 60,
      fovSpeed: 4,
      pitch: -0.04,
      visor: 1.0, // 0..1 helmet-aperture strength at frame top
      interior: true,
      // Keep the view ahead while letting the driver glance into a bend.
      lookInto: 0.06,
    }
    this.interior = null

    this.chase = {
      back: 5.95,
      backSpeed: 0.85, // metres behind at speed
      height: 1.13,
      heightSpeed: 0.24, // metres above road at speed
      fov: 33.0,
      fovSpeed: 3.0, // vertical degrees; 36.0 flat out
      lookAhead: 0.13,
      lookAheadSpeed: 0.11, // yaw only
      swing: 0.145, // rad of follow-yaw lag allowed
      rollPerG: 0.0155,
      // Vertical framing as fractions of frame height from the top.
      horizon: 0.325, // target horizon
      floorFrac: 0.96, // lowest ground line
      ceilFrac: 0.3, // highest airbox crown
      floorZ: 2.1, // car-local +Z of the ground reference
      ceilY: 1.02, // car-local crown height
      maxPitch: 0.26, // rad, hard clamp either way
    }

    this.highChase = {
      ...this.chase,
      back: 8.4,
      height: 3.2,
      heightSpeed: 0.32,
      fov: 50,
      horizon: 0.32,
      maxPitch: 0.48,
      rollPerG: 0.008,
    }

    this.transitionTime = 0.85
    this._blend = 1
    this._blendRate = 0

    this.roadShake = 0
    this._suspPrev = null
    this._suspRate = 0

    this._states = new Map()
    this._poseA = new Pose()
    this._poseB = new Pose()
    this._pose = new Pose()
  }

  follow(target: FollowTarget): this {
    this.target?.driver?.setCockpitView(false)
    this.target = target
    return this
  }

  setMode(mode: string, instant = false): this {
    if (!CAMERA_MODE_LOOKUP.includes(mode)) return this
    const next = mode as CameraMode
    if (next === this.mode) return this
    this.prevMode = this.mode
    this.mode = next
    if (
      instant ||
      this.mode === 'cockpit' ||
      this.prevMode === 'cockpit' ||
      this.mode === 'helmet' ||
      this.prevMode === 'helmet' ||
      this.mode === 'rear' ||
      this.prevMode === 'rear' ||
      this.transitionTime <= 0 ||
      !this._states.has(this.prevMode)
    ) {
      this._blend = 1
      this._blendRate = 0
      this.needsSnap = true
    } else {
      this._blend = 0
      this._blendRate = 1 / this.transitionTime
      // Re-seed the destination solver so stale yaw/height velocity from a
      // previous visit never spikes or snaps during the blend.
      const nextState = this._states.get(next)
      if (nextState) nextState.ready = false
    }
    return this
  }

  cycleMode(): this {
    const i = (CAMERA_MODES as readonly string[]).indexOf(this.mode)
    return this.setMode(CAMERA_MODES[(i + 1) % CAMERA_MODES.length])
  }

  /** Hard cut: kills any in-flight transition and teleports every spring. */
  snap(): this {
    this.needsSnap = true
    this._blend = 1
    this._blendRate = 0
    for (const s of this._states.values()) s.ready = false
    return this
  }

  _state(mode: CameraMode): SolverState {
    let s = this._states.get(mode)
    if (!s) {
      s = new SolverState(this.baseFov)
      this._states.set(mode, s)
    }
    return s
  }

  update(dt: number): void {
    let t = this.target
    if (!t) return
    dt = clamp(dt, 1e-4, 0.1)
    this.time += dt

    this._carFrame(t)
    if (t.formation) this.roadShake = 0
    else this._roadNoise(t, dt)

    const snap = this.needsSnap
    const A = this._solve(this.mode, t, dt, snap, this._poseA)

    if (this._blend < 1) {
      this._blend = Math.min(1, this._blend + this._blendRate * dt)
      const B = this._solve(this.prevMode, t, dt, false, this._poseB)
      const u = smootherstep(this._blend)
      this._pose.copy(B)
      this._pose.pos.lerp(A.pos, u)
      this._pose.look.lerp(A.look, u)
      this._pose.up.lerp(A.up, u).normalize()
      this._pose.fov = lerp(B.fov, A.fov, u)
      this._pose.roll = lerp(B.roll, A.roll, u)
      this._pose.focus = lerp(B.focus, A.focus, u)
      this._pose.shakeScale = lerp(B.shakeScale, A.shakeScale, u)
    } else {
      this._pose.copy(A)
    }

    this.needsSnap = false
    if (this.lookBack) {
      this._pose.pos.copy(t.position).addScaledVector(_fwd, -2.6)
      this._pose.pos.y += 1.35
      this._pose.look.copy(this._pose.pos).addScaledVector(_fwd, -30)
      this._pose.fov = 65
      this._pose.roll = 0
    }
    this._apply(this._pose, dt)
    this._updateInterior(t, dt)
  }

  // Build on first cockpit use so other modes pay nothing; attach to the
  // circuit's existing scene root.
  _updateInterior(t: FollowTarget, dt: number): void {
    const K = this.cockpit
    const inCockpit = this.mode === 'cockpit' && !this.lookBack
    const driver = t.driver
    driver?.setCockpitView(inCockpit)
    if (!K.interior || !inCockpit) {
      if (this.interior) {
        this.interior.bindDriver()
        this.interior.visor.visible = false
      }
      return
    }
    if (!this.interior) {
      let root: THREE.Object3D =
        this.circuit && this.circuit.group ? this.circuit.group : this.camera
      while (root.parent) root = root.parent
      if (!(root as THREE.Scene).isScene) return
      this.interior = new CockpitInterior()
      root.add(this.interior.visor)
    }
    const it = this.interior
    it.bindDriver(driver)
    it.update(dt, t.telemetry)
    this.camera.updateMatrixWorld(true)
    it.poseVisor(this.camera, K.visor)
  }

  /** Release the cockpit prop; the rig owns no other GPU resources. */
  dispose(): this {
    this.target?.driver?.setCockpitView(false)
    this.camera.near = this.defaultNear
    this.camera.updateProjectionMatrix()
    if (this.interior) {
      this.interior.visor.removeFromParent()
      this.interior.dispose()
      this.interior = null
    }
    return this
  }

  _carFrame(t: FollowTarget): void {
    _fwd.set(0, 0, -1).applyQuaternion(t.quaternion)
    _right.set(1, 0, 0).applyQuaternion(t.quaternion)
    _carUp.set(0, 1, 0).applyQuaternion(t.quaternion)
    this._carYaw = Math.atan2(-_fwd.x, -_fwd.z)
    this._carPitch = Math.asin(clamp(-_fwd.y, -1, 1))
    // Roll about the car's own forward axis: +ve = rolled onto its right side.
    this._carRoll = Math.atan2(-_right.y, Math.max(1e-4, _carUp.y))
  }

  // Road excitation uses suspension velocity, so a loaded car stays still but
  // a kerb strike shakes.
  _roadNoise(t: FollowTarget, dt: number): void {
    const susp = t.telemetry && t.telemetry.suspension
    if (susp && susp.length) {
      let prev = this._suspPrev
      if (!prev || prev.length !== susp.length) {
        prev = new Float32Array(susp.length)
        for (let i = 0; i < susp.length; i++) prev[i] = susp[i]
        this._suspPrev = prev
      }
      let rate = 0
      for (let i = 0; i < susp.length; i++) {
        rate += Math.abs(susp[i] - prev[i])
        prev[i] = susp[i]
      }
      rate /= susp.length * Math.max(dt, 1e-4)
      // 0 on a smooth surface, 1 over a kerb.
      this._suspRate = lerp(
        this._suspRate,
        clamp(rate / 1.5, 0, 1),
        1 - Math.exp(-dt * 14),
      )
    } else {
      this._suspRate *= Math.exp(-dt * 4)
    }
    const speed = t.speed ?? 0
    const speedN = clamp(speed / this.topSpeed, 0, 1)
    // Suspension already reflects the roughness of grass and gravel.
    const suspension = this._suspRate * 0.65 * smoothstep(0.5, 2, speed)
    const excite = suspension + speedN * speedN * 0.16
    this.roadShake = lerp(
      this.roadShake,
      clamp(excite, 0, 1.2),
      1 - Math.exp(-dt * 9),
    )
    if (excite < 0.001 && this.roadShake < 0.001) this.roadShake = 0
  }

  _solve(
    mode: CameraMode,
    t: FollowTarget,
    dt: number,
    snap: boolean,
    out: Pose,
  ): Pose {
    const st = this._state(mode)
    const first = snap || !st.ready
    switch (mode) {
      case 'helmet':
        this._solveOnboard(st, t, dt, first, out, 'helmet')
        break
      case 'cockpit':
        this._solveOnboard(st, t, dt, first, out, 'cockpit')
        break
      case 'bumper':
        this._solveOnboard(st, t, dt, first, out, 'bumper')
        break
      case 'side':
      case 'front':
      case 'rear':
      case 'trackside':
        this._solveDirector(st, t, first, out, mode)
        break
      default:
        this._solveChase(
          st,
          t,
          dt,
          first,
          out,
          mode === 'highChase' ? this.highChase : this.chase,
        )
        break
    }
    st.ready = true
    return out
  }

  /** Low, close director shots: car-relative side/nose-on tracking and a fixed trackside tripod. */
  _solveDirector(
    st: SolverState,
    t: FollowTarget,
    first: boolean,
    out: Pose,
    mode: 'side' | 'front' | 'rear' | 'trackside',
  ): void {
    const speed = t.speed ?? 0
    const focus = this.mounts.chaseFocus
    _tmp2.copy(focus).applyQuaternion(t.quaternion).add(t.position)
    if (first) {
      st.prevYaw = Math.random() < 0.5 ? -1 : 1 // which side
      if (mode === 'trackside') {
        // Tripod just outside the next corner's apex, then left alone.
        const c = this.circuit
        const s0 = t.telemetry?.trackS
        if (c?.pointAt && c.sampleAt && s0 != null) {
          let bestS = c.wrapS(s0 + 35 + speed * 0.5)
          let bestK = 0
          for (let d = 40; d <= 280; d += 15) {
            const s = c.wrapS(s0 + d)
            const k = Math.abs(c.curvatureAt(s))
            if (k > bestK * 1.05) {
              bestK = k
              bestS = s
            }
          }
          const outside = c.curvatureAt(bestS) > 0 ? -1 : 1
          let offMag = c.sampleAt(bestS).width + 3.2
          if (this.barrierLimit) {
            offMag = Math.min(offMag, this.barrierLimit(bestS, outside) - 0.8)
          }
          _tmp.copy(c.pointAt(bestS, offMag * outside, 0.7))
        } else {
          _tmp
            .copy(t.position)
            .addScaledVector(_fwd, 35 + speed * 0.5)
            .addScaledVector(_right, st.prevYaw * 6)
          _tmp.y = t.position.y + 0.7
        }
        st.body.set(_tmp)
      }
    }
    const side = st.prevYaw
    if (mode === 'rear') {
      // Rear-facing T-cam mounted just behind the airbox pod, framing the
      // engine cover, rear wing, rear tyres, and the track behind.
      _pos
        .copy(t.position)
        .addScaledVector(_carUp, 1.22)
        .addScaledVector(_fwd, -0.18)
      _dirA
        .copy(_fwd)
        .negate()
        .addScaledVector(_carUp, Math.tan(-0.19))
        .normalize()
      out.pos.copy(_pos)
      out.look.copy(_pos).addScaledVector(_dirA, 60)
      out.up.copy(_carUp)
      out.fov = 68
      out.roll = 0
      out.focus = 18
      out.shakeScale = 1.05
      return
    }
    if (mode === 'side') {
      // Mounted on the car's flank, looking down the road like an onboard.
      _pos
        .copy(t.position)
        .addScaledVector(_right, side * 1.15)
        .addScaledVector(_fwd, -0.4)
      _pos.y = t.position.y + 0.45
      out.pos.copy(_pos)
      out.look
        .copy(_pos)
        .addScaledVector(_fwd, 30)
        .addScaledVector(_right, side * -1.5)
      out.up.set(0, 1, 0)
      out.fov = 62
      out.roll = 0
      out.focus = 30
      out.shakeScale = 1
      return
    } else if (mode === 'front') {
      _pos
        .copy(t.position)
        .addScaledVector(_fwd, 8.5)
        .addScaledVector(_right, side * 1.4)
      // Follow the road height ahead so a rising slope never swallows the lens.
      let rise = 0
      const c = this.circuit
      const s0 = t.telemetry?.trackS
      if (c?.pointAt && s0 != null) {
        rise = c.pointAt(c.wrapS(s0 + 8.5), 0).y - c.pointAt(s0, 0).y
      }
      _pos.y = t.position.y + rise + 0.55
      out.fov = 40
    } else {
      _pos.copy(st.body.x)
      out.fov = 24
    }
    out.pos.copy(_pos)
    out.look.copy(_tmp2)
    out.up.set(0, 1, 0)
    out.roll = 0
    out.focus = out.pos.distanceTo(_tmp2)
    out.shakeScale = 0.3
  }

  /** Curvature `d` metres down the road, +ve = the track turns right. */
  _curvatureAhead(t: FollowTarget, d: number): number {
    const c = this.circuit
    if (!c || !t.telemetry) return 0
    const s = t.telemetry.trackS
    if (s === undefined || s === null) return 0
    return c.curvatureAt(c.wrapS(s + d))
  }

  _solveChase(
    st: SolverState,
    t: FollowTarget,
    dt: number,
    first: boolean,
    out: Pose,
    C: ChaseTunables,
  ): void {
    const speed = t.speed ?? 0
    const speedN = clamp(speed / this.topSpeed, 0, 1)
    const carYaw = this._carYaw

    // --- follow basis ---
    // Spring yaw, not position: a damped spring lags by `a / k` (3.2 m sideways
    // at k = 11, 3.5 g), so feed-forward the yaw rate for zero lag on a
    // constant-radius corner.
    const previousYaw = st.yaw.x
    const yawRate = first ? 0 : wrapAngle(carYaw - st.prevYaw) / dt
    st.prevYaw = carYaw
    const k = 34 - speedN * 10 // looser at speed gives more sweep
    if (first) st.yaw.set(carYaw, yawRate)
    else st.yaw.step(carYaw, k, dt, yawRate * 0.7, 1)
    // Swing limit: on this long lens, 11 deg of sweep is a third of the frame.
    const lowSpeedFollow = smoothstep(5, 19, speed)
    const swing = C.swing * lerp(0.55, 1, lowSpeedFollow)
    st.yaw.x = carYaw + clamp(wrapAngle(st.yaw.x - carYaw), -swing, swing)

    const aheadD = 26 + speedN * 46
    const kA = this._curvatureAhead(t, aheadD * 0.62)
    const lead =
      clamp(-kA * aheadD * 0.55, -0.3, 0.3) * lerp(0.4, 1, lowSpeedFollow)
    if (first) st.aux.set(lead)
    else st.aux.step(lead, 9, dt, 0, 1)

    const basisYaw = st.yaw.x + st.aux.x * 0.55
    yawDir(st.yaw.x, _basis)

    // --- placement ---
    const back = C.back + speedN * C.backSpeed
    const height = C.height + speedN * C.heightSpeed
    // Follow road height, not the car's, so kerbs and crests do not launch the
    // lens; blend toward the car under big elevation change.
    _tmp.copy(t.position).addScaledVector(_basis, -back)
    let baseY = t.position.y
    if (this.circuit && this.circuit.surfaceHeightAt) {
      const gy = this.circuit.surfaceHeightAt(_tmp.x, _tmp.z)
      // Never let a crest's drop in road height pull the lens under the car.
      if (Number.isFinite(gy)) {
        baseY = clamp(
          lerp(t.position.y, gy, 0.55),
          t.position.y - 0.85,
          t.position.y + 1.4,
        )
        baseY = Math.max(baseY, gy + 0.25)
      }
    }
    _pos.set(_tmp.x, baseY + height, _tmp.z)
    // Pitch slightly with the road so a crest does not aim at the sky; the aim
    // solver already holds the horizon.
    _pos.y += clamp(-this._carPitch, -0.35, 0.35) * back * 0.16

    // Residual spring: soft vertically (heave over kerbs), stiff horizontally.
    if (first) {
      st.body.set(_pos)
      st.carMoved = false
    } else if (t.formation) {
      // The grid approach is scripted. Carry both springs with the interpolated
      // car, so braking and lateral weaving cannot pull the aim behind it.
      _q.setFromAxisAngle(_up, st.yaw.x - previousYaw)
      for (const spring of [st.body, st.lookS]) {
        spring.x.sub(st.prevCarPosition).applyQuaternion(_q).add(t.position)
        spring.v.applyQuaternion(_q)
      }
      st.body.step(_pos, 260, 46, dt)
    } else {
      // Feed forward the car's motion. Changes in the mount and sampled
      // road height should pass through the spring.
      _tmp2.copy(t.position).sub(st.prevCarPosition).divideScalar(dt)
      // Seed spring velocity on the first moving frame after a snap so
      // starting mid-motion (e.g. formation lap) never pulls the camera back.
      if (!st.carMoved && _tmp2.lengthSq() > 1e-4) {
        st.body.v.copy(_tmp2)
        st.carMoved = true
      }
      st.body.step(_pos, 260, 46, dt, _tmp2)
    }
    st.prevCarPosition.copy(t.position)
    out.pos.copy(st.body.x)

    // --- lens ---
    // Choose the lens before aiming: framing offsets below are fractions of the
    // half-FOV it produces.
    out.fov = this._fovStep(st, C.fov + speedN * C.fovSpeed, first, 7, dt)
    const tanV = Math.tan(THREE.MathUtils.degToRad(out.fov) * 0.5)

    // --- horizontal aim ---
    // Blend horizontal look directions from the car toward the road ahead;
    // blending directions bounds off-centre drift. Keep it yaw-only, since a
    // vertical term walks the diffuser off frame.
    _tmp
      .copy(t.position)
      .addScaledVector(_fwd, this.mounts.chaseFocus.z)
      .addScaledVector(_right, this.mounts.chaseFocus.x)
    _tmp.y += this.mounts.chaseFocus.y
    _dirA.copy(_tmp).sub(out.pos)
    const carDist = _dirA.length() || 1
    _dirA.y = 0
    if (_dirA.lengthSq() < 1e-8) _dirA.copy(_basis)
    else _dirA.normalize()

    yawDir(basisYaw, _tmp2)
    const w = C.lookAhead + speedN * C.lookAheadSpeed
    _dirB
      .copy(_dirA)
      .multiplyScalar(1 - w)
      .addScaledVector(_tmp2, w)
    _dirB.y = 0
    if (_dirB.lengthSq() < 1e-8) _dirB.copy(_basis)
    else _dirB.normalize()

    // --- vertical framing: a target plus two hard constraints ---
    // The horizon sits at ndc y = tan(depression) / tan(halfV), and a landmark
    // at elevation `el` lands at tan(el + down) / tan(halfV); solve the ceiling
    // first so the floor wins a conflict.
    let down = Math.atan((1 - 2 * C.horizon) * tanV)
    // Ceiling: keep the airbox crown below `ceilFrac`.
    down = Math.min(
      down,
      Math.atan((1 - 2 * C.ceilFrac) * tanV) -
        this._frameAngle(t, out.pos, _dirB, 0, C.ceilY),
    )
    // Floor: keep the ground line under the diffuser above `floorFrac`, or the
    // car floats.
    down = Math.max(
      down,
      Math.atan((1 - 2 * C.floorFrac) * tanV) -
        this._frameAngle(t, out.pos, _dirB, C.floorZ, null),
    )
    down = clamp(down, -C.maxPitch, C.maxPitch)
    // Tilt the view with the road: nose up on climbs, down on descents.
    down = clamp(down + this._carPitch * 0.55, -C.maxPitch, C.maxPitch)
    if (first) st.pitch.set(down)
    else st.pitch.step(down, 90, dt, 0, 1)
    down = st.pitch.x

    _dirC.copy(_dirB).multiplyScalar(Math.cos(down))
    _dirC.y = -Math.sin(down)

    _look.copy(out.pos).addScaledVector(_dirC, carDist + 14 + speedN * 22)
    if (first) st.lookS.set(_look)
    else st.lookS.step(_look, 150, 150, dt, null)
    out.look.copy(st.lookS.x)

    out.roll =
      -clamp(t.telemetry?.gLat ?? 0, -5, 5) * C.rollPerG * 2 -
      this._carRoll * 0.45
    out.focus = carDist
    out.up.set(0, 1, 0)
    out.shakeScale = 0.85
  }

  /** Elevation above horizontal of a car-referenced landmark seen from `pos`
   * along `axis`; positive is above. `localZ` is car-local +Z (backward),
   * `localY` is car-local height or null for ground, and distance is measured
   * along the aim axis. */
  _frameAngle(
    t: FollowTarget,
    pos: THREE.Vector3,
    axis: THREE.Vector3,
    localZ: number,
    localY: number | null,
  ): number {
    _tmp2.copy(t.position).addScaledVector(_fwd, -localZ)
    if (localY === null) {
      let gy = t.position.y
      if (this.circuit && this.circuit.surfaceHeightAt) {
        const g = this.circuit.surfaceHeightAt(_tmp2.x, _tmp2.z)
        if (Number.isFinite(g)) gy = g
      }
      _tmp2.y = gy
    } else {
      _tmp2.addScaledVector(_carUp, localY)
    }
    const dy = _tmp2.y - pos.y
    _tmp2.sub(pos)
    _tmp2.y = 0
    return Math.atan2(dy, Math.max(0.5, _tmp2.dot(axis)))
  }

  _solveOnboard(
    st: SolverState,
    t: FollowTarget,
    dt: number,
    first: boolean,
    out: Pose,
    kind: 'cockpit' | 'helmet' | 'bumper',
  ): void {
    const speed = t.speed ?? 0
    const speedN = clamp(speed / this.topSpeed, 0, 1)
    const gLat = clamp(t.telemetry?.gLat ?? 0, -6, 6)
    const gLong = clamp(t.telemetry?.gLong ?? 0, -6, 6)

    const mount =
      kind === 'cockpit'
        ? this.mounts.cockpitEye
        : kind === 'helmet'
          ? this.mounts.helmet
          : this.mounts.bumper
    _pos
      .copy(t.position)
      .addScaledVector(_right, mount.x)
      .addScaledVector(_carUp, mount.y)
      .addScaledVector(_fwd, -mount.z)

    let yawOff = 0,
      pitchOff = 0,
      roll = 0,
      fov: number

    if (kind === 'cockpit') {
      // --- g-force head movement ---
      // The helmet is a mass on a neck: it lags the chassis, thrown OUTWARD in
      // a corner and forward under braking.
      _tmp
        .set(0, 0, 0)
        .addScaledVector(_right, clamp(-gLat * 0.0135, -0.055, 0.055))
        .addScaledVector(_fwd, clamp(gLong * 0.0125, -0.05, 0.05))
      _tmp.y += -Math.abs(gLat) * 0.004
      if (first) st.head.set(_tmp)
      else st.head.step(_tmp, 90, 90, dt, null)
      _pos.add(st.head.x)

      // --- helmet looks into the corner ---
      const K = this.cockpit
      const steer = clamp(t.telemetry?.steer ?? 0, -1, 1)
      const want = K.lookInto * steer
      yawOff = first ? st.aux.set(want) : st.aux.step(want, 18, dt, 0, 1)
      pitchOff = K.pitch
      // Drivers keep their eyes level: counter-roll most of the chassis roll,
      // then add a little lateral-g head tilt.
      roll = -this._carRoll * 0.15 - gLat * 0.0135
      fov = K.fov + speedN * K.fovSpeed
      out.shakeScale = 1.35
    } else if (kind === 'helmet') {
      const steer = clamp(t.telemetry?.steer ?? 0, -1, 1)
      const want = 0.03 * steer
      yawOff = first ? st.aux.set(want) : st.aux.step(want, 18, dt, 0, 1)
      pitchOff = -0.32
      roll = -this._carRoll * 0.15 - gLat * 0.012
      fov = 76 + speedN * 5
      out.shakeScale = 1.15
    } else {
      yawOff = 0
      // A low nose camera wants level-to-slightly-down; tipped up, two-thirds
      // of the frame is sky.
      pitchOff = -0.055
      roll = -gLat * 0.01
      fov = 58 + speedN * 8
      out.shakeScale = 1.6
    }

    // Aim in the car's own frame so the horizon banks with the chassis.
    _dirA
      .copy(_fwd)
      .addScaledVector(_right, Math.tan(yawOff))
      .addScaledVector(_carUp, Math.tan(pitchOff))
      .normalize()

    out.pos.copy(_pos)
    out.look.copy(_pos).addScaledVector(_dirA, 60)
    out.fov = this._fovStep(st, fov, first, 6, dt)
    out.roll = roll
    out.focus = kind === 'bumper' ? 12 : kind === 'helmet' ? 18 : 22
    out.up.copy(_carUp)
  }

  _fovStep(
    st: SolverState,
    want: number,
    first: boolean,
    k: number,
    dt: number,
  ): number {
    return first ? st.fovS.set(want) : st.fovS.step(want, k, dt, 0, 1)
  }

  _apply(p: Pose, dt: number): void {
    this.fov = p.fov

    this.position.copy(p.pos)
    this.lookAt.copy(p.look)
    this.focusDistance = p.focus

    // --- shake ---
    const sc = p.shakeScale
    const road = this.roadShake * sc
    const T = this.time
    const rx = (fbm1(T * 9.3 + 41.0) * 0.7 + fbm1(T * 27.7) * 0.3) * road
    const ry = (fbm1(T * 11.7 + 63.0) * 0.7 + fbm1(T * 31.3) * 0.3) * road

    const posAmp = 0.028
    const rotAmp = 0.0075

    _m.lookAt(this.position, this.lookAt, p.up)
    _q.setFromRotationMatrix(_m)

    this.camera.position.copy(this.position)
    this.camera.quaternion.copy(_q)
    // Positional shake in the camera's own frame keeps it readable at any FOV.
    this.camera.translateX(rx * 0.5 * posAmp)
    this.camera.translateY(ry * 0.5 * posAmp)

    this.roll = lerp(this.roll, p.roll, 1 - Math.exp(-dt * 9))
    this.camera.rotateX(ry * rotAmp)
    this.camera.rotateY(rx * rotAmp)
    this.camera.rotateZ(this.roll + rx * 0.4 * rotAmp * 1.4)

    const closeNear =
      !this.lookBack &&
      (this.mode === 'cockpit' ||
        this.mode === 'helmet' ||
        this.mode === 'rear' ||
        ((this.prevMode === 'cockpit' ||
          this.prevMode === 'helmet' ||
          this.prevMode === 'rear') &&
          this._blend < 1))
    const near = closeNear ? COCKPIT_NEAR : this.defaultNear
    if (
      this.camera.near !== near ||
      Math.abs(this.camera.fov - this.fov) > 0.005
    ) {
      this.camera.near = near
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
  }
}
