/** The camera rig: mode solvers for chase, onboard and title shots. */
import * as THREE from 'three'
import { clamp, lerp } from 'tinker-share/lib/math'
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
const _basisR = new THREE.Vector3()

const CAMERA_MODES = ['highChase', 'chase', 'cockpit', 'bumper'] as const

type CameraMode = (typeof CAMERA_MODES)[number] | 'menu'

const CAMERA_MODE_LOOKUP: readonly string[] = CAMERA_MODES

/** Car-local mount points. Ground plane under the CoG is the origin, -Z fwd. */
const MOUNTS = {
  // The driver's eye point: measured, not chosen — at 0.91 the halo stays in
  // the lower third with open road above (shots/d2-eye0*.png). Do not move past
  // z = -0.15.
  cockpitEye: new THREE.Vector3(0.0, 0.91, -0.215), // see CockpitInterior
  // Mount the camera above the nose, clear of the body across car kits.
  bumper: new THREE.Vector3(0.0, 0.72, -2.6),
  // Chase subject anchor: y is the height the lens is TRAINED on, not the
  // car's.
  chaseFocus: new THREE.Vector3(0.0, 0.86, 0.15),
}

const TAU = Math.PI * 2

// --------------------------------------------------------------------------

function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU
  if (a < 0) a += TAU
  return a - Math.PI
}

function smootherstep(t: number): number {
  t = clamp(t, 0, 1)
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/** Deterministic value noise, C1 continuous — used for hand-held float. */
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

// Analytic damped-spring integrator: closed form, so it is unconditionally
// stable and frame-rate independent, which keeps captures reproducible.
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
    // Solve in the target's own frame: the error at the START is (x - to) +
    // ffv*dt — dropping that term double-counts the feed-forward.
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
function yawRight(yaw: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.cos(yaw), 0, -Math.sin(yaw))
}

// --------------------------------------------------------------------------

class SolverState {
  pos: THREE.Vector3
  look: THREE.Vector3
  fov: number
  roll: number
  focus: number
  ready: boolean
  yaw: SpringAngle
  pitch: Spring1
  aux: SpringAngle
  fovS: Spring1
  body: Spring3
  lookS: Spring3
  head: Spring3
  prevYaw: number
  prevLook: THREE.Vector3
  t: number

  constructor(fov: number) {
    this.pos = new THREE.Vector3()
    this.look = new THREE.Vector3()
    this.fov = fov
    this.roll = 0
    this.focus = 10
    this.ready = false
    this.yaw = new SpringAngle()
    this.pitch = new Spring1()
    this.aux = new SpringAngle()
    this.fovS = new Spring1(fov)
    this.body = new Spring3()
    this.lookS = new Spring3()
    this.head = new Spring3()
    this.prevYaw = 0
    this.prevLook = new THREE.Vector3()
    this.t = 0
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
  circuit: CameraCircuit | null
  topSpeed: number
  mode: CameraMode
  prevMode: CameraMode
  target: FollowTarget | null

  /** Final blended pose — `position`/`lookAt` are kept for compatibility. */
  position: THREE.Vector3
  lookAt: THREE.Vector3
  velocity: THREE.Vector3
  lookVelocity: THREE.Vector3

  baseFov: number
  fov: number
  roll: number
  focusDistance: number
  time: number
  needsSnap: boolean

  // Per-rig copies of the car-local mount points, so a game can expose a seat
  // slider without touching the shared module-level `MOUNTS`.
  mounts: CameraMounts

  // Cockpit view. `pitch` is the ONLY framing number here in an absolute unit —
  // a cockpit has fixed geometry.
  cockpit: CockpitTunables
  interior: CockpitInterior | null // lazily built CockpitInterior

  // Chase framing: at 6.4 m a 2 m car subtends 24 % of frame width only at ~41
  // deg VERTICAL FOV, and the ramps are kept small (0.40..0.45 of frame width
  // everywhere, `tools/_camframe.mjs`).
  // The vertical is a CONSTRAINT PAIR, not an offset — see `_solveChase`.
  chase: ChaseTunables
  highChase: ChaseTunables

  orbitAngle = 0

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

  declare _live: FollowTarget
  _scene: THREE.Object3D | null = null
  declare _carYaw: number
  declare _carPitch: number
  declare _carRoll: number

  constructor(
    camera: THREE.PerspectiveCamera,
    { circuit, topSpeed = 95 }: CameraRigOptions = {},
  ) {
    this.camera = camera
    this.circuit = circuit ?? null
    this.topSpeed = topSpeed
    this.mode = 'chase'
    this.prevMode = 'chase'
    this.target = null

    this.position = new THREE.Vector3()
    this.lookAt = new THREE.Vector3()
    this.velocity = new THREE.Vector3()
    this.lookVelocity = new THREE.Vector3()

    this.baseFov = 62
    this.fov = 62
    this.roll = 0
    this.focusDistance = 10
    this.time = 0
    this.needsSnap = true

    this.mounts = {
      cockpitEye: MOUNTS.cockpitEye.clone(),
      bumper: MOUNTS.bumper.clone(),
      chaseFocus: MOUNTS.chaseFocus.clone(),
    }

    this.cockpit = {
      // 52 deg vertical is 82 deg horizontal. At 62 deg the front tyres subtend
      // 29 deg each at 1.4 m and fill the frame (shots/cam2-cockpit.png).
      fov: 52,
      fovSpeed: 6,
      // rad; NEGATIVE = pitched DOWN, and pitching further down moves the whole
      // interior UP the frame: at -0.075 the dash LCD's bottom row sat ~18 px
      // from the bottom edge at 16:9 and went off it at 21:9.
      pitch: -0.088, // rad; the wheel rim and the halo apex both read
      visor: 1.0, // 0..1 strength of the helmet aperture at frame top
      interior: true, // render the wheel / hands / mirrors / dash
      // How far the helmet turns into the corner. The old 0.42 turned the head
      // 14 deg and pushed the outside mirror off frame; 8 deg still reads.
      lookInto: 0.24,
    }
    this.interior = null // lazily built CockpitInterior

    this.chase = {
      back: 5.95,
      backSpeed: 0.85, // metres behind the car, + at speed
      height: 0.88,
      heightSpeed: 0.24, // metres above the road behind the car
      fov: 33.0,
      fovSpeed: 3.0, // vertical degrees; 36.0 flat out
      lookAhead: 0.13,
      lookAheadSpeed: 0.11, // YAW ONLY (see solver)
      swing: 0.145, // rad of follow-yaw lag allowed
      outside: 0.45, // metres of cross-corner offset (see solver)
      rollPerG: 0.0155,
      // Vertical framing, all as fractions of FRAME HEIGHT measured from the top.
      horizon: 0.325, // where the true horizon wants to sit
      floorFrac: 0.96, // the car's ground line may go no lower
      ceilFrac: 0.3, // the airbox crown may go no higher
      floorZ: 2.1, // car-local +Z of the ground reference
      ceilY: 1.02, // car-local height of the crown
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
    if (this.target?.driver) this.target.driver.visible = true
    this.target = target
    return this
  }

  setMode(mode: string, instant = false): this {
    if (mode !== 'menu' && !CAMERA_MODE_LOOKUP.includes(mode)) return this
    const next = mode as CameraMode
    if (next === this.mode) return this
    this.prevMode = this.mode
    this.mode = next
    if (instant || this.transitionTime <= 0 || !this._states.has(this.prevMode)) {
      this._blend = 1
      this._blendRate = 0
      this.needsSnap = true
    } else {
      this._blend = 0
      this._blendRate = 1 / this.transitionTime
    }
    return this
  }

  cycleMode(): this {
    const i = CAMERA_MODE_LOOKUP.indexOf(this.mode)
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
    this._live = t

    this._carFrame(t)
    this._roadNoise(t, dt)

    const snap = this.needsSnap
    const A = this._solve(this.mode, t, dt, snap, this._poseA)

    if (this._blend < 1) {
      this._blend = Math.min(1, this._blend + this._blendRate * dt)
      const B = this._solve(this.prevMode, t, dt, false, this._poseB)
      const u = smootherstep(this._blend)
      this._pose.copy(B)
      this._pose.pos.lerp(A.pos, u)
      this._pose.look.lerp(A.look, u)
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

  // The cockpit prop. Built on first use, so a game that never selects
  // `cockpit` pays nothing, and added to the scene the circuit is already in.
  _updateInterior(t: FollowTarget, dt: number): void {
    const K = this.cockpit
    const wIn =
      this.mode === 'cockpit' ? (this._blend < 1 ? this._blend : 1) : 0
    const wOut =
      this.prevMode === 'cockpit' && this._blend < 1 ? 1 - this._blend : 0
    const w = this.lookBack ? 0 : Math.max(wIn, wOut)

    const driver = this.target?.driver
    if (driver) driver.visible = !K.interior || w <= 0.001
    if (!K.interior || w <= 0.001) {
      if (this.interior) {
        this.interior.group.visible = false
        this.interior.visor.visible = false
      }
      return
    }
    if (!this.interior) {
      let root: THREE.Object3D =
        this.circuit && this.circuit.group ? this.circuit.group : this.camera
      while (root.parent) root = root.parent
      if (!(root as THREE.Scene).isScene) return // nothing to attach to yet
      this.interior = new CockpitInterior()
      this._scene = root
      root.add(this.interior.group)
      root.add(this.interior.visor)
    }
    const it = this.interior
    it.group.visible = true
    it.setEye(this.mounts.cockpitEye)
    // Steering first, THEN the pose: `pose()` ends with a forced
    // `updateMatrixWorld`, so the wheel's new angle is already in its matrix.
    it.update(dt, t.telemetry, t.telemetry ? t.telemetry.steer : 0)
    it.pose(t.position, t.quaternion)
    this.camera.updateMatrixWorld(true)
    it.poseVisor(this.camera, K.visor * w)
    // The mirrors are a live pass of this same scene — it runs HERE so the
    // target is filled before the frame's own render samples it.
    if (this._scene) it.renderMirror(this._scene, t.position, t.quaternion)
  }

  /** Release the cockpit prop. The rig itself owns no other GPU resources. */
  dispose(): this {
    if (this.target?.driver) this.target.driver.visible = true
    if (this.interior) {
      this.interior.group.removeFromParent()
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

  // Road excitation, measured from suspension VELOCITY: a car compressed under
  // load does not shake but a kerb strike does.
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
      // 0 at a smooth surface, 1 at a kerb.
      this._suspRate = lerp(
        this._suspRate,
        clamp(rate / 1.5, 0, 1),
        1 - Math.exp(-dt * 14),
      )
    } else {
      this._suspRate *= Math.exp(-dt * 4)
    }
    const speedN = clamp((t.speed ?? 0) / this.topSpeed, 0, 1)
    const off = t.telemetry && t.telemetry.onTrack === false ? 1 : 0
    const excite = this._suspRate * 0.85 + off * 0.55 + speedN * speedN * 0.16
    this.roadShake = lerp(
      this.roadShake,
      clamp(excite, 0, 1.2),
      1 - Math.exp(-dt * 9),
    )
  }

  _solve(
    mode: CameraMode,
    t: FollowTarget,
    dt: number,
    snap: boolean,
    out: Pose,
  ): Pose {
    const st = this._state(mode)
    st.t += dt
    const first = snap || !st.ready
    switch (mode) {
      case 'cockpit':
        this._solveOnboard(st, t, dt, first, out, 'cockpit')
        break
      case 'bumper':
        this._solveOnboard(st, t, dt, first, out, 'bumper')
        break
      case 'menu':
        this._solveMenu(t, out)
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

    // --- follow basis -------------------------------------------------------
    // Spring the yaw, not the position: a damped spring lags its target by `a /
    // k` metres (3.2 m sideways at k = 11, 3.5 g). Feed-forward the car's own
    // yaw rate and a constant-radius corner produces zero lag.
    const yawRate = first ? 0 : wrapAngle(carYaw - st.prevYaw) / dt
    st.prevYaw = carYaw
    const k = 34 - speedN * 10 // looser at speed = more sweep
    if (first) st.yaw.set(carYaw, yawRate)
    else st.yaw.step(carYaw, k, dt, yawRate * 0.85, 0.92)
    // Swing limit: a fraction of the half-horizontal-FOV — on the long lens
    // this rig uses, 11 deg of sweep is a third of the frame.
    const swing = C.swing
    st.yaw.x = carYaw + clamp(wrapAngle(st.yaw.x - carYaw), -swing, swing)

    const aheadD = 26 + speedN * 46
    const kA = this._curvatureAhead(t, aheadD * 0.62)
    const lead = clamp(-kA * aheadD * 0.55, -0.3, 0.3)
    if (first) st.aux.set(lead)
    else st.aux.step(lead, 9, dt, 0, 1)

    const basisYaw = st.yaw.x + st.aux.x * 0.55
    yawDir(st.yaw.x, _basis)
    yawRight(st.yaw.x, _basisR)

    // --- placement ----------------------------------------------------------
    const back = C.back + speedN * C.backSpeed
    const height = C.height + speedN * C.heightSpeed
    // Follow the road's height, not the car's, so kerbs and crests do not
    // launch the camera; blend towards the car under big elevation change.
    _tmp.copy(t.position).addScaledVector(_basis, -back)
    let baseY = t.position.y
    if (this.circuit && this.circuit.surfaceHeightAt) {
      const gy = this.circuit.surfaceHeightAt(_tmp.x, _tmp.z)
      // Over a crest the ground behind is far below the car; never let that
      // drop the lens under the car, or you end up filming the gearbox.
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
    // A cross-corner offset pushes the lens toward the INSIDE of the turn and
    // then aims BACK AT THE CAR, so the focus of expansion moves off-axis by
    // atan(offset / back): 0.45 m over a 6.4 m boom puts the FOE 77 px right of
    // centre (tools/_c5foe.mjs).
    _pos.addScaledVector(_basisR, clamp(kA * 260, -C.outside, C.outside))
    // Pitch with the road so a crest does not point the lens at the sky. Kept
    // SMALL: the aim solver below already holds the horizon.
    _pos.y += clamp(-this._carPitch, -0.35, 0.35) * back * 0.16

    // Residual spring: soft vertically (heave over kerbs), stiff horizontally.
    if (first) st.body.set(_pos)
    else {
      _tmp2.copy(_pos).sub(st.prevLook) // reuse prevLook as prev desired pos
      _tmp2.divideScalar(dt)
      st.body.step(_pos, 260, 46, dt, _tmp2)
    }
    st.prevLook.copy(_pos)
    out.pos.copy(st.body.x)

    // --- lens ---------------------------------------------------------------
    // The lens is chosen BEFORE the aim: every framing offset below is a
    // fraction of the half-FOV it produces.
    out.fov = this._fovStep(st, C.fov + speedN * C.fovSpeed, first, 7, dt)
    const tanV = Math.tan(THREE.MathUtils.degToRad(out.fov) * 0.5)

    // --- horizontal aim -----------------------------------------------------
    // Look at the car, then blend a fraction of the way toward a point down the
    // road. Blending DIRECTIONS (not points) bounds how far off-centre the car
    // can get. YAW-ONLY: a vertical term walks the diffuser off frame.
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

    // --- vertical framing: a target plus two hard constraints ---------------
    // The horizon sits at ndc y = tan(depression) / tan(halfV); a landmark at
    // elevation `el` lands at tan(el + down) / tan(halfV). Ceiling first, floor
    // second, so the floor always wins a conflict.
    let down = Math.atan((1 - 2 * C.horizon) * tanV)
    // Ceiling: the airbox crown may not climb above `ceilFrac`.
    down = Math.min(
      down,
      Math.atan((1 - 2 * C.ceilFrac) * tanV) -
        this._frameAngle(t, out.pos, _dirB, 0, C.ceilY),
    )
    // Floor: the car's GROUND LINE (the tarmac under the diffuser) may not fall
    // below `floorFrac`. Lose it and the car floats.
    down = Math.max(
      down,
      Math.atan((1 - 2 * C.floorFrac) * tanV) -
        this._frameAngle(t, out.pos, _dirB, C.floorZ, null),
    )
    down = clamp(down, -C.maxPitch, C.maxPitch)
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
      -clamp(t.telemetry?.gLat ?? 0, -5, 5) * C.rollPerG - this._carRoll * 0.25
    out.focus = carDist
    out.up.set(0, 1, 0)
    out.shakeScale = 0.85
  }

  // Elevation of a car-referenced framing landmark above the horizontal, as
  // seen from `pos` along the horizontal unit `axis`. Positive = above.
  //
  // `localZ` is a car-local +Z (backward) station; `localY` a car-local height,
  // or null for a GROUND reference. Distance is measured along the aim axis.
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
    kind: 'cockpit' | 'bumper',
  ): void {
    const speed = t.speed ?? 0
    const speedN = clamp(speed / this.topSpeed, 0, 1)
    const gLat = clamp(t.telemetry?.gLat ?? 0, -6, 6)
    const gLong = clamp(t.telemetry?.gLong ?? 0, -6, 6)

    const mount = kind === 'cockpit' ? this.mounts.cockpitEye : this.mounts.bumper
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
      // --- g-force head movement -------------------------------------------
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

      // --- helmet looks into the corner -------------------------------------
      const kA = this._curvatureAhead(t, 34 + speedN * 34)
      const steer = t.telemetry?.steer ?? 0
      const K = this.cockpit
      const want = clamp(
        (-kA * 62 - steer * 0.1) * (K.lookInto / 0.42),
        -0.46,
        0.46,
      )
      yawOff = first ? st.aux.set(want) : st.aux.step(want, 26, dt, 0, 1)
      // A REAL cockpit is pitched DOWN: the wheel rim, the dash screen and the
      // gloves live 20–35 deg below the eyeline.
      pitchOff = K.pitch
      // Drivers keep their eyes level: counter-roll most of the chassis roll,
      // then add a touch of lateral-g head tilt.
      roll = -this._carRoll * 0.4 - gLat * 0.0085
      fov = K.fov + speedN * K.fovSpeed
      out.shakeScale = 1.35
    } else {
      yawOff = 0
      // A low nose camera wants a level-to-slightly-down line:
      // tipped up, two thirds of the frame is sky.
      pitchOff = -0.055
      roll = 0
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
    out.focus = kind === 'bumper' ? 12 : 22
    // Onboards are bolted to the tub: the horizon banks with the chassis, and
    // the driver's neck takes a fraction of it back out (see `roll` above).
    out.up.copy(_carUp)
  }

  _solveMenu(t: FollowTarget, out: Pose): void {
    const a = this.orbitAngle + 0.3

    // A slow dolly: the radius and height breathe out of phase with the orbit,
    // so the parallax reads even on a near-static shot.
    const dolly = 0.25
    const breathe = dolly * Math.sin(a * 0.63 + 0.4)
    const r = 11.5 + breathe * 0.9
    const h = 1.55 + Math.sin(a * 0.81 + 1.1) * 0.16 * dolly

    // Orbit in the CAR's frame: a = 0 is the right flank, a = PI/2 is dead
    // ahead.
    _pos
      .copy(t.position)
      .addScaledVector(_right, Math.cos(a) * r)
      .addScaledVector(_fwd, Math.sin(a) * r)
    let gy = t.position.y
    if (this.circuit && this.circuit.surfaceHeightAt) {
      const y = this.circuit.surfaceHeightAt(_pos.x, _pos.z)
      if (Number.isFinite(y)) gy = y
    }
    _pos.y = gy + h

    // Aim ahead of the CoG so the car sits back from centre with running room
    // in front of the nose; aiming above the airbox shoves it into the bottom
    // third.
    const lead = -0.28 * r
    _look
      .copy(t.position)
      .addScaledVector(_fwd, 0.35 + lead * 0.55)
      .addScaledVector(_right, -Math.sin(a) * lead * 0.9)
    _look.y = t.position.y + 0.68

    out.pos.copy(_pos)
    out.look.copy(_look)
    out.fov = 29
    out.roll = 0
    out.focus = _pos.distanceTo(t.position)
    out.up.set(0, 1, 0)
    out.shakeScale = 0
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

    this.velocity
      .subVectors(p.pos, this.position)
      .divideScalar(Math.max(dt, 1e-4))
    this.lookVelocity
      .subVectors(p.look, this.lookAt)
      .divideScalar(Math.max(dt, 1e-4))
    this.position.copy(p.pos)
    this.lookAt.copy(p.look)
    this.focusDistance = p.focus

    // ---- shake -------------------------------------------------------------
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

    if (Math.abs(this.camera.fov - this.fov) > 0.005) {
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
  }
}

// --------------------------------------------------------------------------
