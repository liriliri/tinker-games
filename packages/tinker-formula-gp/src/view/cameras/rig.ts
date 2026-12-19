/** The camera rig: mode solvers for chase, onboard, TV and hero shots. */
import * as THREE from 'three'
import { clamp, lerp } from 'tinker-share/lib/math'
import { makeRng, hashSeed, type Rng } from 'tinker-share/textures/share/noise'
import type {
  CameraCircuit,
  CameraCircuitSample,
  CameraMounts,
  CameraRigOptions,
  ChaseTunables,
  CockpitTunables,
  FollowTarget,
  SetModeOptions,
  TvCamera,
} from './types'
import { ReplayBuffer } from './replay'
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

const CAMERA_MODES = [
  'chase',
  'cockpit',
  'halo',
  'tcam',
  'bumper',
  'tv',
  'hero',
  'wide',
] as const

type CameraMode = (typeof CAMERA_MODES)[number]

const CAMERA_MODE_LOOKUP = CAMERA_MODES as readonly string[]

/** Car-local mount points. Ground plane under the CoG is the origin, -Z fwd. */
export const MOUNTS = {
  // REAL COCKPIT: the driver's eye point, raised so the lens clears the tub
  // rim, halo hoop and nose. The helmet shell (centre 0.690/-0.196, semi-axes
  // 0.142 x 0.149 x 0.159) stays inside the 0.25 m near plane — do not move
  // this back past z = -0.15.
  //
  // The height is measured, not chosen: it decides how much road is in shot.
  // At 181 km/h (shots/d2-eye0*.png, horizon 0.42) eye y 0.80 stacks the halo
  // band, chassis top and nose across the middle of frame; 0.91 keeps the hoop
  // in the lower third with a quarter-frame of open road above it.
  // `CockpitInterior` is authored against this point and RIDES it.
  cockpitEye: new THREE.Vector3(0.0, 0.91, -0.215), // see CockpitInterior
  // The BROADCAST onboard, the one F1 calls the "halo cam". Height is not
  // cosmetic: the halo apex is at y 0.786, z -0.748 and its rear mounts at
  // y 0.512, z +0.216 — BEHIND the lens. At 0.895 the apex sits only 0.11 m
  // above the sightline and the rear mounts sweep past 15 cm from the lens,
  // so the hoop eats the top half of the road (shots/eyeA.png); at 0.975 it
  // drops into the lower third with the pillar centred.
  haloCam: new THREE.Vector3(0.0, 0.975, -0.215),
  // T-cam: on a pod on the airbox crown. The engine cover peaks at y 0.995 /
  // z 0.06, so 1.10 clears it by 10 cm and z 0.16 puts the crown lip just
  // inside the bottom of frame the way a T-cam onboard reads.
  tcam: new THREE.Vector3(0.0, 1.1, 0.16),
  // Nose cam: it has to be AHEAD of the front wing, not behind it. At z -1.98
  // the mainplane (top y ~0.30, z -2.7…-3.0) sits on the sightline and the
  // middle of frame is a slab of carbon (shots/cam-bumper.png); at the nose
  // tip the wing falls away below the lens.
  bumper: new THREE.Vector3(0.0, 0.41, -2.3),
  // Chase subject anchor. y is the height above the road the lens is TRAINED
  // on, not the height of the car: `_solveChase` solves the vertical framing
  // as a constraint pair, so this point only sets the horizontal aim.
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
/** Two octaves — enough character without looking like a sine wave. */
function fbm1(x: number): number {
  return vnoise(x) * 0.72 + vnoise(x * 2.17 + 19.3) * 0.28
}

// Analytic damped-spring integrator. Closed form rather than explicit Euler,
// so it is unconditionally stable and frame-rate independent: a 30 fps frame
// and two 60 fps frames land in the same place, which keeps captures
// reproducible. Returns [x, v] through the module-level `_sp` pair to avoid
// allocating.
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
    // Solve in the target's own frame. `to` is the target at the END of the
    // step, so the error at the START is (x - to) + ffv*dt; forgetting that term
    // double-counts the feed-forward and parks the spring a full
    // `ffv * dt / (1 - decay)` behind — metres, at racing speed.
    const r = solveSpring(this.x - to + ffv * dt, this.v - ffv, k, dt, zeta)
    this.x = r[0] + to
    this.v = r[1] + ffv
    return this.x
  }
}

/** As above, on the shortest arc — the state is rebased before each step. */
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
  prevAim: number
  prevPitchAim: number
  prevLook: THREE.Vector3
  // Second finite-difference slot: a solver that springs BOTH position and aim
  // needs a previous-desired for each, or the aim spring runs without
  // feed-forward and lags 2v/omega — 31 m at racing speed on a k = 26 spring.
  prevAimPos: THREE.Vector3
  t: number
  i: number // active trackside camera, tv only
  dwell: number
  seed: number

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
    this.prevAim = 0
    this.prevPitchAim = 0
    this.prevLook = new THREE.Vector3()
    this.prevAimPos = new THREE.Vector3()
    this.t = 0
    this.i = 0
    this.dwell = 0
    this.seed = 0
  }
}

/** Output frame of a solver. */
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
  shake: number
  time: number
  rng: Rng
  needsSnap: boolean

  // Per-rig copies of the car-local mount points, so a game can expose a seat
  // slider (and a test can A/B an eye height) without touching the shared
  // module-level `MOUNTS`.
  mounts: CameraMounts

  // Cockpit view. `pitch` is the lens depression in radians and the ONLY
  // framing number here in an absolute unit, because a cockpit has fixed
  // physical geometry — the wheel really is 40 cm below the eyeline.
  // Everything else lives on `CockpitInterior`.
  cockpit: CockpitTunables
  interior: CockpitInterior | null // lazily built CockpitInterior

  // Chase framing. These are FRAMING numbers, not taste: at 6.4 m of lens-to-
  // car distance a 2 m wide car subtends 24 % of frame width only if the
  // horizontal FOV is ~66 deg, which at 16:9 is 41 deg VERTICAL. Speed sense
  // is bought back with the distance/FOV ramp plus motion blur, not a wide
  // lens that flattens the car.
  //
  // THE VERTICAL IS A CONSTRAINT PAIR, NOT AN OFFSET — see `_solveChase`. The
  // ground line under the diffuser is a hard constraint and the horizon a
  // soft target, because a car whose contact patches are off-frame floats.
  //
  // SUBJECT SIZE IS A CONSTANT, NOT A FUNCTION OF SPEED. `back` and `fov`
  // both ramp with speed and both SHRINK the car, so the two multiply: at
  // back +1.20 / fov +4.0 the car lost 26 % of its frame width between 180
  // and 330 km/h (measured, `tools/_camframe.mjs`: 0.397 -> 0.348). The ramps
  // are small enough that the car holds 0.40..0.45 of frame width
  // everywhere.
  chase: ChaseTunables

  // hero orbit (the `beauty` shot pokes these directly)
  orbitAngle: number
  orbitSpeed: number
  orbitAngleTrim: number
  orbitRadius: number
  orbitHeight: number
  orbitFov: number
  orbitAim: number
  orbitDolly: number
  orbitLead: number

  transitionTime: number
  _blend: number
  _blendRate: number

  // shake channels — impact (kerbs, contact) vs road (suspension velocity)
  roadShake: number
  _suspPrev: Float32Array | null
  _suspRate: number

  _states: Map<CameraMode, SolverState>
  _poseA: Pose
  _poseB: Pose
  _pose: Pose

  tvCameras: TvCamera[]
  _activeTv: number
  tvHoldMin: number
  tvHoldMax: number

  private _replay?: ReplayBuffer
  get replay() {
    return (this._replay ??= new ReplayBuffer())
  }
  clearReplay() {
    this._replay?.clear()
    this.replaying = false
  }
  lookBack = false
  recording: boolean
  replaying: boolean
  _replayTime: number
  _replayRate: number

  _sampleOut: CameraCircuitSample | null = null
  declare _live: FollowTarget
  _scene: THREE.Object3D | null = null
  declare _carYaw: number
  declare _carPitch: number
  declare _carRoll: number

  constructor(
    camera: THREE.PerspectiveCamera,
    { circuit, topSpeed = 95, replaySeconds = 24 }: CameraRigOptions = {},
  ) {
    this.camera = camera
    this.circuit = circuit ?? null
    this.topSpeed = topSpeed
    this.mode = 'chase'
    this.prevMode = 'chase'
    this.target = null

    /** Final blended pose — `position`/`lookAt` are kept for compatibility. */
    this.position = new THREE.Vector3()
    this.lookAt = new THREE.Vector3()
    this.velocity = new THREE.Vector3()
    this.lookVelocity = new THREE.Vector3()

    this.baseFov = 62
    this.fov = 62
    this.roll = 0
    this.focusDistance = 10
    this.shake = 0
    this.time = 0
    this.rng = makeRng(hashSeed('camera'))
    this.needsSnap = true

    // Per-rig copies of the car-local mount points, so a game can expose a seat
    // position slider (and a test can A/B an eye height) without reaching into
    // the module-level `MOUNTS`, which every rig shares.
    this.mounts = {
      cockpitEye: MOUNTS.cockpitEye.clone(),
      haloCam: MOUNTS.haloCam.clone(),
      tcam: MOUNTS.tcam.clone(),
      bumper: MOUNTS.bumper.clone(),
      chaseFocus: MOUNTS.chaseFocus.clone(),
    }

    // Cockpit view. `pitch` is the lens depression in radians and is the ONLY
    // framing number here in an absolute unit, because a cockpit has fixed
    // physical geometry — the wheel really is 40 cm below the eyeline.
    // Everything else lives on `CockpitInterior` so a seat slider only has to
    // move the eye.
    this.cockpit = {
      // 52 deg vertical is 82 deg horizontal. At 62 deg vertical (98 horizontal)
      // the front tyres subtend 29 deg each at 1.4 m and the frame becomes two
      // enormous barrels of tread with a fisheye horizon between them
      // (shots/cam2-cockpit.png). The mirrors were the only reason to go wide,
      // and they are cheated inboard instead.
      fov: 52,
      fovSpeed: 6,
      // rad; NEGATIVE = pitched DOWN, and pitching further down moves the whole
      // interior UP the frame. At -0.075 the dash LCD's bottom row ('KM/H' and
      // the ERS bar) sat within ~18 px of the bottom edge at 16:9 and went off
      // it at 21:9 — a cropped instrument cluster reads as a framing accident.
      // 1.3 deg more depression is 2.6 % of frame height; with the wheel and
      // screen lift in `CockpitInterior` the panel now clears the edge by ~6 %.
      pitch: -0.088, // rad; the wheel rim and the halo apex both read
      visor: 1.0, // 0..1 strength of the helmet aperture at frame top
      interior: true, // render the wheel / hands / mirrors / dash
      // How far the helmet turns into the corner. The old 0.42 turned the head
      // 14 deg, sliding the whole car — both mirrors included — 0.29 ndc across
      // the frame and pushing the outside mirror off it. 8 deg still reads as
      // looking into the apex.
      lookInto: 0.24,
    }
    this.interior = null // lazily built CockpitInterior

    // Chase framing. These are FRAMING numbers, not taste: at 6.4 m of lens-to-
    // car distance a 2 m wide car subtends 24 % of frame width only if the
    // horizontal FOV is ~66 deg, which at 16:9 is 41 deg VERTICAL. Speed sense
    // is bought back with the distance/FOV ramp plus motion blur, not a wide
    // lens that flattens the car.
    //
    // THE VERTICAL IS A CONSTRAINT PAIR, NOT AN OFFSET — see `_solveChase`. The
    // ground line under the diffuser is a hard constraint and the horizon a
    // soft target, because a car whose contact patches are off-frame floats.
    //
    // SUBJECT SIZE IS A CONSTANT, NOT A FUNCTION OF SPEED. `back` and `fov`
    // both ramp with speed and both SHRINK the car, so the two multiply: at
    // back +1.20 / fov +4.0 the car lost 26 % of its frame width between 180
    // and 330 km/h (measured, `tools/_camframe.mjs`: 0.397 -> 0.348). The ramps
    // are small enough that the car holds 0.40..0.45 of frame width
    // everywhere.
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

    // hero orbit (the `beauty` shot pokes these directly)
    this.orbitAngle = 0.72
    this.orbitSpeed = 0.22
    this.orbitAngleTrim = 0.42 // pushes `orbitAngle` toward a true 3/4 front
    this.orbitRadius = 6.9
    // Low, but below the airbox (1.05 m) rather than below the beltline: the car
    // still breaks the horizon, and the lens can be tipped slightly DOWN, which
    // is the only thing that gets the empty sky band out of the top of frame.
    this.orbitHeight = 0.84
    this.orbitFov = 31
    // Metres above the ground the lens is aimed at. RAISING THIS LOWERS THE
    // CAR: tipping the lens up pushes the subject down the frame
    // (shots/c3-beauty.png vs c4-beauty.png). 0.68 it is.
    this.orbitAim = 0.68
    this.orbitDolly = 1 // 0 disables the dolly-in/parallax move
    this.orbitLead = 0.06 // 0..1 — how far the nose is off frame centre

    this.transitionTime = 0.85
    this._blend = 1
    this._blendRate = 0

    // shake channels — impact (kerbs, contact) vs road (suspension velocity)
    this.roadShake = 0
    this._suspPrev = null
    this._suspRate = 0

    this._states = new Map()
    this._poseA = new Pose()
    this._poseB = new Pose()
    this._pose = new Pose()

    this.tvCameras = circuit ? this._buildTvCameras(circuit) : []
    this._activeTv = 0
    this.tvHoldMin = 2.1
    this.tvHoldMax = 9.0

    if (replaySeconds > 0)
      this._replay = new ReplayBuffer({ seconds: replaySeconds })
    this.recording = replaySeconds > 0
    this.replaying = false
    this._replayTime = 0
    this._replayRate = 1
  }

  // config

  follow(target: FollowTarget): this {
    if (this.target?.driver) this.target.driver.visible = true
    this.target = target
    return this
  }

  setMode(mode: string, opts?: SetModeOptions | boolean | null): this {
    if (!CAMERA_MODE_LOOKUP.includes(mode)) return this
    const next = mode as CameraMode
    if (next === this.mode) return this
    // The world feed cuts. Blending a 65-degree chase into a 12-degree long
    // lens reads as a rocket launch, never as a camera change.
    const instant =
      opts === true ||
      (typeof opts === 'object' && opts !== null && opts.instant) ||
      next === 'tv' ||
      this.mode === 'tv'
    const dur =
      (typeof opts === 'object' && opts !== null
        ? opts.transition
        : undefined) ?? this.transitionTime
    this.prevMode = this.mode
    this.mode = next
    if (instant || dur <= 0 || !this._states.has(this.prevMode)) {
      this._blend = 1
      this._blendRate = 0
      this.needsSnap = true
    } else {
      this._blend = 0
      this._blendRate = 1 / dur
    }
    return this
  }

  cycleMode(): this {
    const i = CAMERA_MODES.indexOf(this.mode)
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

  /** 0..1 impulse — kerb strike, lockup, contact, gear shift. */
  addShake(a: number): this {
    this.shake = Math.min(1.6, this.shake + a)
    return this
  }

  setBaseFov(f: number): this {
    this.baseFov = f
    return this
  }

  // replay

  // Play the ring buffer back from `offset` seconds ago. The rig substitutes a
  // synthetic follow-target, so every camera mode works on replayed data.
  //
  // RECORDING KEEPS RUNNING while a replay plays back. It has to: the sim is
  // still stepping, and if the recorder pauses (or worse, the buffer is
  // cleared on exit) then the *next* replay has nothing but the handful of
  // frames since the last one. Playback advances at `rate` and the write head
  // at 1, so the two never collide; `sample()` clamps if the playhead falls
  // off the tail.
  startReplay({
    offset = 10,
    rate = 0.6,
    mode = null,
  }: { offset?: number; rate?: number; mode?: string | null } = {}): boolean {
    if (this.replay.count < 4) return false
    this._replayTime = Math.max(this.replay.oldest, this.replay.newest - offset)
    this._replayRate = rate
    this.replaying = true
    if (mode) this.setMode(mode, { instant: true })
    else this.snap()
    return true
  }

  /** 0..1 — how far through the recorded window the playhead is. */
  get replayProgress(): number {
    const d = this.replay.duration
    if (!this.replaying || d <= 0) return 0
    return clamp((this._replayTime - this.replay.oldest) / d, 0, 1)
  }

  /** Jump the playhead. `t` is seconds before the newest recorded sample. */
  seekReplay(secondsAgo: number): this {
    this._replayTime = clamp(
      this.replay.newest - secondsAgo,
      this.replay.oldest,
      this.replay.newest,
    )
    this.snap()
    return this
  }

  setReplayRate(r: number): this {
    this._replayRate = r
    return this
  }

  stopReplay(): this {
    if (!this.replaying) return this
    this.replaying = false
    this.recording = true
    this.snap()
    return this
  }

  // tv cameras

  // A world-feed camera plan: towers on the outside of every meaningful corner,
  // low "apron" cameras tight to the barrier, and a long lens down each straight.
  _buildTvCameras(circuit: CameraCircuit): TvCamera[] {
    const rng = makeRng(hashSeed('camera/tv-plan'))
    const cams: TvCamera[] = []
    const step = circuit.step
    const n = circuit.samples.length

    // 1. Corner towers: find local maxima of |curvature|, spaced out.
    const used: number[] = []
    const minGap = 95
    const cand: number[] = []
    for (let i = 0; i < n; i++) cand.push(i)
    cand.sort(
      (a, b) =>
        Math.abs(circuit.samples[b].curvature) -
        Math.abs(circuit.samples[a].curvature),
    )
    for (const i of cand) {
      const s = i * step
      if (Math.abs(circuit.samples[i].curvature) < 1 / 420) break
      if (
        used.some((u) => {
          const d = Math.abs(
            circuit.wrapS(s - u) > circuit.length * 0.5
              ? circuit.wrapS(s - u) - circuit.length
              : circuit.wrapS(s - u),
          )
          return d < minGap
        })
      )
        continue
      used.push(s)
      if (used.length >= 14) break
    }

    for (const s of used) {
      const sm = circuit.sampleAt(s)
      const side = sm.curvature !== 0 ? -Math.sign(sm.curvature) : 1
      const low = rng() < 0.34
      const dist = low ? 8.5 + rng() * 4.5 : 17 + rng() * 14
      // Tower height is what sets the depression angle, and depression angle is
      // what decides whether the shot reads as a race or as a map. A real corner
      // tower is 5–11 m at 25–35 m out, i.e. 9–20 deg down; 24–30 deg fills three
      // quarters of the frame with tarmac.
      const height = low ? 2.2 + rng() * 1.2 : 5.0 + rng() * 5.2
      // Sit slightly before the apex so the car comes towards the lens.
      const back = 26 + rng() * 30
      const at = circuit.sampleAt(circuit.wrapS(s - back))
      const p = new THREE.Vector3()
        .copy(at.position)
        .addScaledVector(at.right, side * (circuit.halfWidth + dist))
      p.y += height
      cams.push({
        s: circuit.wrapS(s - back),
        aimS: s,
        position: p,
        side,
        kind: low ? 'apron' : 'tower',
        lead: -170 - rng() * 60,
        trail: 70 + rng() * 60,
        // minFov is what actually decides subject size, and it was the single
        // reason the world feed looked like a webcam: clamped at 10.5 deg, a tower
        // 40 m out holds 13 m of frame and the car is 15 % of it. Race broadcast
        // uses 60–100x box lenses; 2.6 deg vertical (~ a 1000 mm equivalent) is
        // ordinary for a corner camera.
        seed: rng() * 1000,
        minFov: low ? 8.0 : 2.6,
        maxFov: low ? 62 : 40,
      })
    }

    // 2. Straight cameras: long lens on the centreline axis, far down the road.
    for (const z of circuit.drsZones ?? []) {
      const at = circuit.sampleAt(circuit.wrapS(z.endS - 12))
      const p = new THREE.Vector3()
        .copy(at.position)
        .addScaledVector(
          at.right,
          (rng() < 0.5 ? 1 : -1) * (circuit.halfWidth + 11 + rng() * 8),
        )
      p.y += 5.5 + rng() * 3.5
      cams.push({
        s: circuit.wrapS(z.endS - 12),
        aimS: circuit.wrapS(z.endS - 12),
        position: p,
        side: 1,
        kind: 'straight',
        lead: -300 - rng() * 90,
        trail: 45,
        seed: rng() * 1000,
        minFov: 1.8,
        maxFov: 34,
      })
    }

    // 3. Backfill so no part of the lap is uncovered.
    const gap = 165
    for (let s = 0; s < circuit.length; s += gap) {
      const near = cams.some((c) => {
        let d = circuit.wrapS(c.s - s)
        if (d > circuit.length * 0.5) d -= circuit.length
        return Math.abs(d) < gap * 0.62
      })
      if (near) continue
      const sm = circuit.sampleAt(s)
      const side =
        sm.curvature !== 0 ? -Math.sign(sm.curvature) : cams.length % 2 ? 1 : -1
      const p = new THREE.Vector3()
        .copy(sm.position)
        .addScaledVector(sm.right, side * (circuit.halfWidth + 15 + rng() * 12))
      p.y += 4.5 + rng() * 4.5
      cams.push({
        s,
        aimS: circuit.wrapS(s + 55),
        position: p,
        side,
        kind: 'tower',
        lead: -180 - rng() * 50,
        trail: 80,
        seed: rng() * 1000,
        minFov: 2.6,
        maxFov: 42,
      })
    }

    cams.sort((a, b) => a.s - b.s)
    return cams
  }

  // `circuit.sampleAt` allocates a fresh Sample unless it is handed an `out`,
  // and this is called from a per-frame solver. Reuse one, lazily shaped by the
  // circuit's own first return value so we never hard-code its field list.
  _sample(s: number): CameraCircuitSample {
    if (!this._sampleOut) this._sampleOut = this.circuit!.sampleAt(s)
    return this.circuit!.sampleAt(s, this._sampleOut)
  }

  /** Signed metres from camera `c` to the car (negative = car approaching). */
  _tvRel(c: TvCamera, s: number): number {
    let d = this.circuit!.wrapS(s - c.s)
    if (d > this.circuit!.length * 0.5) d -= this.circuit!.length
    return d
  }

  _tvScore(c: TvCamera, s: number, carPos: THREE.Vector3): number {
    const rel = this._tvRel(c, s)
    if (rel < c.lead || rel > c.trail) return -1
    const d = c.position.distanceTo(carPos)
    if (d < 9 || d > 340) return -1
    // Best when the car is still coming toward the lens and 40–140 m out.
    const approach = rel < 0 ? 1 : 0.35
    const near = 1 - clamp(Math.abs(d - 62) / 130, 0, 1)
    // Depression angle: a world feed wants some sky in the top of frame. Almost
    // straight down (a crane over the apex) reads as a map, not a race.
    const elev = Math.asin(clamp((c.position.y - carPos.y) / d, -1, 1))
    const elevOk = 1 - clamp((elev - 0.13) / 0.3, 0, 1) * 0.92
    const kindBias = c.kind === 'apron' ? 0.9 : c.kind === 'straight' ? 1.05 : 1
    return (0.55 + near * 0.9) * approach * kindBias * elevOk
  }

  // update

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
    dt = Math.min(Math.max(dt, 1e-4), 0.1)
    this.time += dt

    // Record the LIVE state even while replaying — see startReplay().
    if (this.recording) this.replay.push(dt, t)
    if (this.replaying) {
      this._replayTime += dt * this._replayRate
      if (this._replayTime > this.replay.newest)
        this._replayTime = this.replay.newest
      if (this._replayTime < this.replay.oldest)
        this._replayTime = this.replay.oldest
      t = this.replay.sample(this._replayTime)
    }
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

  // The cockpit prop. Built on first use, so a game that never selects `cockpit`
  // pays nothing for it, and added to the scene the circuit is already in — the
  // rig is handed a camera, not a scene, and reaching up through the circuit
  // group is the only documented object that is guaranteed to be parented.
  _updateInterior(t: FollowTarget, dt: number): void {
    const K = this.cockpit
    // How much of the frame the cockpit solver currently owns.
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
    // `updateMatrixWorld`, so the wheel's new angle and the arm aim it drives are
    // already in their local matrices when the world transforms are rebuilt.
    it.update(dt, t.telemetry, t.telemetry ? t.telemetry.steer : 0)
    it.pose(t.position, t.quaternion)
    this.camera.updateMatrixWorld(true)
    it.poseVisor(this.camera, K.visor * w)
    // The mirrors are a live pass of this same scene — see `renderMirror`. It runs
    // HERE, inside the update, so the target is filled before the frame's own
    // render samples it.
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

  // Road excitation, measured from suspension VELOCITY rather than position, so
  // a car sitting compressed under load does not shake and a kerb strike does.
  // This is the channel that is deliberately decoupled from `addShake()`.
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
    this.shake *= Math.exp(-dt * 5.2)
  }

  // solvers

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
      case 'halo':
        this._solveOnboard(st, t, dt, first, out, 'halo')
        break
      case 'tcam':
        this._solveOnboard(st, t, dt, first, out, 'tcam')
        break
      case 'bumper':
        this._solveOnboard(st, t, dt, first, out, 'bumper')
        break
      case 'tv':
        this._solveTv(st, t, dt, first, out)
        break
      case 'hero':
        this._solveHero(st, t, dt, first, out)
        break
      case 'wide':
        this._solveWide(st, t, dt, first, out)
        break
      default:
        this._solveChase(st, t, dt, first, out)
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

  // chase

  _solveChase(
    st: SolverState,
    t: FollowTarget,
    dt: number,
    first: boolean,
    out: Pose,
  ): void {
    const speed = t.speed ?? 0
    const speedN = clamp(speed / this.topSpeed, 0, 1)
    const carYaw = this._carYaw

    // --- follow basis -------------------------------------------------------
    // Spring the yaw, not the position: a critically damped spring with velocity
    // feed-forward still lags its target by `a / k` metres — 3.2 m sideways at
    // k = 11 and 3.5 g — and a lag of that size shows up as bad framing. The
    // follow BASIS (a yaw angle) is sprung instead and the camera is placed
    // rigidly on it, so the lag reads as the broadcast "camera swings wide on
    // turn-in". Feed-forward the car's own yaw rate and a constant-radius corner
    // produces zero lag; only turn-IN swings wide.
    const yawRate = first ? 0 : wrapAngle(carYaw - st.prevYaw) / dt
    st.prevYaw = carYaw
    const k = 34 - speedN * 10 // looser at speed = more sweep
    if (first) st.yaw.set(carYaw, yawRate)
    else st.yaw.step(carYaw, k, dt, yawRate * 0.85, 0.92)
    // Swing limit. It is a fraction of the half-horizontal-FOV, not a constant:
    // on the long lens this rig now uses, 11 deg of sweep is a third of the
    // frame and puts the car on the edge.
    const swing = this.chase.swing
    st.yaw.x = carYaw + clamp(wrapAngle(st.yaw.x - carYaw), -swing, swing)

    // Corner look-ahead: aim the whole rig slightly into the coming corner.
    const aheadD = 26 + speedN * 46
    const kA = this._curvatureAhead(t, aheadD * 0.62)
    const lead = clamp(-kA * aheadD * 0.55, -0.3, 0.3)
    if (first) st.aux.set(lead)
    else st.aux.step(lead, 9, dt, 0, 1)

    const basisYaw = st.yaw.x + st.aux.x * 0.55
    yawDir(st.yaw.x, _basis)
    yawRight(st.yaw.x, _basisR)

    // --- placement ----------------------------------------------------------
    const C = this.chase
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
    // A little cross-corner offset, so the shot is not a dead-centre rear view.
    //
    // MIND WHAT THIS COSTS THE MOTION BLUR. `kA` is POSITIVE for a right-hand
    // corner and `_basisR` is the camera's right, so this pushes the lens toward
    // the INSIDE of the turn (measured lateral, tools/_c5curv.mjs, is +0.82 m
    // relative to the car through a k = +0.0047 right-hander). The rig then AIMS
    // BACK AT THE CAR, rotating the lens away from the direction it actually
    // travels, so the focus of expansion moves off-axis by roughly
    // atan(offset / back) and the motion streaks radiate from THERE. At 0.90 m
    // over a 6.4 m boom that is ~8 deg against a 29 deg HALF-horizontal-FOV:
    // measured (tools/_c5foe.mjs) the FOE sat 184 px right of centre on a 1600 px
    // frame — 7.3 deg. 0.45 m lands it at 77 px, 9.6 % of the half-width, and
    // keeps the cross-corner read (shots/_c5-out45.png vs _c5-out0.png).
    _pos.addScaledVector(_basisR, clamp(kA * 260, -C.outside, C.outside))
    // Pitch with the road so a crest does not point the lens at the sky. Kept
    // SMALL: the aim solver below already holds the horizon, and on a downhill
    // this term lifted the lens, which forced the floor constraint to bind.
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
    // The lens has to be chosen BEFORE the aim, because every framing offset
    // below is a fraction of the half-FOV it produces (CONTRACT §5).
    out.fov = this._fovStep(st, C.fov + speedN * C.fovSpeed, first, 7, dt)
    const tanV = Math.tan(THREE.MathUtils.degToRad(out.fov) * 0.5)

    // --- horizontal aim -----------------------------------------------------
    // Look at the car, then blend a fraction of the way toward a point down the
    // road. Blending DIRECTIONS (not points) bounds how far off-centre the car
    // can ever get, which is what keeps the framing honest in a hairpin. This is
    // a YAW-ONLY blend: a vertical term would always pitch the lens further DOWN,
    // since the road direction is level while the car sits below the lens — and
    // that is the contribution that walks the diffuser off the bottom of frame.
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
    // The horizon sits at ndc y = tan(depression) / tan(halfV) — exact, and
    // independent of distance — so the depression that puts it at a given
    // fraction of frame height is closed form.
    //
    // A landmark at elevation `el` lands at ndc y = tan(el + down) / tan(halfV),
    // so the depression that puts it at a chosen fraction of frame height is
    // `atan(ndc * tanV) - el` for either bound. Ceiling first, floor second, so
    // the floor always wins a conflict.
    let down = Math.atan((1 - 2 * C.horizon) * tanV)
    // Ceiling: the airbox crown may not climb above `ceilFrac`.
    down = Math.min(
      down,
      Math.atan((1 - 2 * C.ceilFrac) * tanV) -
        this._frameAngle(t, out.pos, _dirB, 0, C.ceilY),
    )
    // Floor: the car's GROUND LINE — the tarmac under the diffuser, where the
    // contact patches and the contact shadow live — may not fall below
    // `floorFrac`. This is the constraint that must never yield: lose it and the
    // car floats.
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

  // Elevation of a car-referenced framing landmark above the horizontal, as seen
  // from `pos` looking along the horizontal unit `axis`. Positive = above.
  //
  // `localZ` is a car-local +Z (backward) station; `localY` a car-local height.
  // Pass `localY = null` for a GROUND reference — the road surface under that
  // station, which is what the contact patches and the contact shadow sit on
  // and therefore the only honest floor for the framing constraint. Distance is
  // measured along the aim axis, not as a euclidean range, so the result is the
  // angle the projection actually uses.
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

  // onboards

  _solveOnboard(
    st: SolverState,
    t: FollowTarget,
    dt: number,
    first: boolean,
    out: Pose,
    kind: 'cockpit' | 'halo' | 'tcam' | 'bumper',
  ): void {
    const speed = t.speed ?? 0
    const speedN = clamp(speed / this.topSpeed, 0, 1)
    const gLat = clamp(t.telemetry?.gLat ?? 0, -6, 6)
    const gLong = clamp(t.telemetry?.gLong ?? 0, -6, 6)

    const mount =
      kind === 'cockpit'
        ? this.mounts.cockpitEye
        : kind === 'halo'
          ? this.mounts.haloCam
          : kind === 'tcam'
            ? this.mounts.tcam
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
      // --- g-force head movement -------------------------------------------
      // The helmet is a mass on a neck: it lags the chassis, so it is thrown
      // OUTWARD in a corner and forward under braking.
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
      // A REAL cockpit is pitched DOWN, not level: the wheel rim, the dash screen
      // and the driver's gloves all live 20–35 deg below the eyeline, and a view
      // that does not show them is not a cockpit view, it is an onboard.
      pitchOff = K.pitch
      // Drivers keep their eyes level: counter-roll most of the chassis roll,
      // then add a touch of lateral-g head tilt.
      roll = -this._carRoll * 0.4 - gLat * 0.0085
      fov = K.fov + speedN * K.fovSpeed
      out.shakeScale = 1.35
    } else if (kind === 'halo') {
      // The broadcast onboard: level, behind the hoop, no head movement.
      yawOff = 0
      pitchOff = -0.03
      roll = -this._carRoll * 0.1
      fov = 51 + speedN * 9
      out.shakeScale = 0.95
    } else if (kind === 'tcam') {
      yawOff = 0
      pitchOff = -0.03
      roll = -this._carRoll * 0.1
      fov = 51 + speedN * 9
      out.shakeScale = 0.95
    } else {
      yawOff = 0
      // A nose cam 0.42 m off the deck wants a level-to-slightly-down line, not
      // the +0.7 deg it had: tipped up, two thirds of the frame is sky.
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
    // Onboards are bolted to the tub: the horizon banks with the chassis. The
    // driver's neck then takes a fraction of it back out (see `roll` above).
    out.up.copy(_carUp)
  }

  // tv

  _solveTv(
    st: SolverState,
    t: FollowTarget,
    dt: number,
    first: boolean,
    out: Pose,
  ): void {
    const c = this.circuit
    const cams = this.tvCameras
    if (!cams.length || !c) {
      this._solveChase(st, t, dt, first, out)
      return
    }

    const s = t.telemetry?.trackS ?? 0
    _tmp.copy(t.position)
    _tmp.y += 0.55

    // --- handoff ------------------------------------------------------------
    // A world feed cuts, it never flies. The incumbent gets a scoring bonus and
    // a minimum dwell; it is dropped the moment the car leaves its arc.
    st.dwell += dt
    if (st.i >= cams.length) st.i = 0
    const curScore = this._tvScore(cams[st.i], s, _tmp)
    let best = st.i
    let bestScore =
      curScore >= 0 && st.dwell < this.tvHoldMax ? curScore + 0.3 : -Infinity
    if (first || curScore < 0 || st.dwell >= this.tvHoldMin) {
      for (let i = 0; i < cams.length; i++) {
        if (i === st.i) continue
        const sc = this._tvScore(cams[i], s, _tmp)
        if (sc > bestScore) {
          bestScore = sc
          best = i
        }
      }
    }
    // Nothing has the car in shot (pit lane, off-track excursion): fall back to
    // whichever tower it is physically closest to.
    if (bestScore === -Infinity && curScore < 0) {
      let bd = Infinity
      for (let i = 0; i < cams.length; i++) {
        const d = cams[i].position.distanceToSquared(_tmp)
        if (d < bd) {
          bd = d
          best = i
        }
      }
    }
    if (best !== st.i) {
      st.i = best
      st.dwell = 0
      first = true
    }
    this._activeTv = st.i
    const cam = cams[st.i]

    // --- pan / tilt with operator lag --------------------------------------
    _dirA.copy(_tmp).sub(cam.position)
    const dist = Math.max(2, _dirA.length())
    const aimYaw = Math.atan2(-_dirA.x, -_dirA.z)
    const aimPitch = Math.asin(clamp(_dirA.y / _dirA.length(), -1, 1))

    const yawRate = first ? 0 : wrapAngle(aimYaw - st.prevAim) / dt
    const pitchRate = first ? 0 : (aimPitch - st.prevPitchAim) / dt
    st.prevAim = aimYaw
    st.prevPitchAim = aimPitch

    // Slightly under-damped: the pan settles with one small overshoot, which is
    // the single most recognisable thing about a hand-operated long lens.
    const panK = 165
    if (first) {
      st.yaw.set(aimYaw, yawRate)
      st.pitch.set(aimPitch, pitchRate)
    } else {
      st.yaw.step(aimYaw, panK, dt, yawRate * 0.93, 0.82)
      st.pitch.step(aimPitch, panK * 0.8, dt, pitchRate * 0.93, 0.86)
    }

    // --- zoom ---------------------------------------------------------------
    // Constant subject size. THE SUBJECT IS 5.5 m LONG, NOT 2 m WIDE: a corner
    // tower sees the car broadside or three-quarter, so the extent that has to
    // fit is the wheelbase-plus-wings, and sizing the span off the car's WIDTH
    // is what cropped the front wing off the edge of every `tv` frame. Hold
    // ~10 m of horizontal frame up close (car ~55 % of width) opening to ~21 m
    // at 150 m (~26 %) — broadcast numbers.
    const spanH = 14.0 + clamp((dist - 60) * 0.075, -4.0, 14)
    const spanV = spanH / 1.778
    const sd = cam.seed
    let want = THREE.MathUtils.radToDeg(2 * Math.atan((spanV * 0.5) / dist))
    want = clamp(want, cam.minFov, cam.maxFov)
    want *= 1 + fbm1(st.t * 0.42 + sd * 0.5) * 0.012
    out.fov = first ? st.fovS.set(want) : st.fovS.step(want, 26, dt, 0, 1)

    // --- framing bias (must be FOV-relative, never metric) ------------------
    // Half-angles of the frame we just chose. Every framing offset below is a
    // fraction of these, so a 6 deg long lens and a 40 deg wide shot compose
    // identically. Doing it in metres — "lead the car by v * 0.06 s" — is how you
    // end up with the subject dead centre up close and off the edge at 150 m.
    const halfV = THREE.MathUtils.degToRad(out.fov) * 0.5
    const halfH = Math.atan(Math.tan(halfV) * 1.778)
    // Headroom: park the car a touch below centre so the shot keeps its horizon.
    // Scaled by depression angle — a low apron camera needs none.
    const elev = Math.asin(clamp((cam.position.y - _tmp.y) / dist, -1, 1))
    const headroom = clamp(elev * 0.55, 0, 0.17) * halfV
    // Lead room: the operator leaves space in the direction of travel, which
    // means aiming AHEAD of the car so the car sits on the trailing side.
    yawRight(st.yaw.x, _tmp2)
    const lat = clamp(_fwd.dot(_tmp2), -1, 1)
    const leadRoom = -0.16 * halfH * lat

    // --- hand-held float ----------------------------------------------------
    const jitter = clamp(0.0012 + dist * 0.00001, 0, 0.004)
    const ny =
      fbm1(st.t * 0.85 + sd) * jitter +
      fbm1(st.t * 3.9 + sd * 1.7) * jitter * 0.3
    const np =
      fbm1(st.t * 0.72 + sd + 40) * jitter * 0.8 +
      fbm1(st.t * 4.3 + sd) * jitter * 0.25

    const yaw = st.yaw.x + ny + leadRoom
    const pitch = clamp(st.pitch.x + np + headroom, -1.35, 1.0)

    yawDir(yaw, _dirB).multiplyScalar(Math.cos(pitch))
    _dirB.y = Math.sin(pitch)

    out.pos.copy(cam.position)
    out.look.copy(cam.position).addScaledVector(_dirB, dist)

    out.roll = fbm1(st.t * 0.55 + sd + 90) * 0.0045
    out.focus = dist
    out.up.set(0, 1, 0)
    out.shakeScale = 0.0 // a tripod does not get the car's road shake
  }

  // hero

  _solveHero(
    st: SolverState,
    t: FollowTarget,
    dt: number,
    first: boolean,
    out: Pose,
  ): void {
    this.orbitAngle += dt * this.orbitSpeed
    const a = this.orbitAngle + this.orbitAngleTrim

    // A slow dolly: the radius and height breathe out of phase with the orbit
    // so the parallax reads even on a near-static shot.
    const breathe = this.orbitDolly * Math.sin(a * 0.63 + 0.4)
    const r = this.orbitRadius + breathe * 0.9
    const h =
      this.orbitHeight + Math.sin(a * 0.81 + 1.1) * 0.16 * this.orbitDolly

    // Orbit in the CAR's frame: a given angle always frames the same 3/4 view.
    // a = 0 -> the car's right flank, a = PI/2 -> dead ahead of the nose.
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

    // Aim ahead of the CoG so the car sits back from centre with running room in
    // front of the nose, and at the car's own VISUAL centre in height. Aiming
    // above the airbox (the obvious "look at the car" choice) tips the lens up
    // and shoves the car into the bottom third under a half-frame of empty sky.
    const lead = this.orbitLead * r
    _look
      .copy(t.position)
      .addScaledVector(_fwd, 0.35 + lead * 0.55)
      .addScaledVector(_right, -Math.sin(a) * lead * 0.9)
    _look.y = t.position.y + this.orbitAim

    out.pos.copy(_pos)
    out.look.copy(_look)
    out.fov = first
      ? st.fovS.set(this.orbitFov)
      : st.fovS.step(this.orbitFov, 12, dt, 0, 1)
    out.roll = 0
    out.focus = _pos.distanceTo(t.position)
    out.up.set(0, 1, 0)
    out.shakeScale = 0
  }

  // wide

  _solveWide(
    st: SolverState,
    t: FollowTarget,
    dt: number,
    first: boolean,
    out: Pose,
  ): void {
    const c = this.circuit
    const speedN = clamp((t.speed ?? 0) / this.topSpeed, 0, 1)
    if (!c || !t.telemetry) {
      _pos
        .copy(t.position)
        .addScaledVector(_fwd, -60)
        .addScaledVector(_right, 40)
      _pos.y += 38
      out.pos.copy(_pos)
      out.look.copy(t.position)
      out.fov = 34
      out.roll = 0
      out.focus = 90
      out.up.set(0, 1, 0)
      out.shakeScale = 0
      return
    }
    // Anchor to the circuit, not the car: a helicopter flying station off the
    // outside of the corner while the car sweeps through the frame.
    //
    // TWO THINGS THIS GETS WRONG IF YOU ARE NOT CAREFUL.
    // 1. LAG. The anchor travels with the car at ~80 m/s. A critically damped
    //    spring tracking a ramp settles 2v/omega BEHIND it — 127 m at the old
    //    k = 1.6 — so the "helicopter" ended up near the car, steeply above it,
    //    and the shot read as a map with no horizon at all. Both the body and
    //    the aim now feed forward their own anchor velocity.
    // 2. DEPRESSION vs LENS. A horizon only appears if the depression angle is
    //    smaller than the half vertical FOV. 24 m up at 60 m out is 17 deg, so
    //    the lens must stay wider than ~36 deg.
    const s = t.telemetry.trackS ?? 0
    const sm = this._sample(c.wrapS(s + 42))
    const side = sm.curvature !== 0 ? -Math.sign(sm.curvature) : 1
    _pos.copy(sm.position).addScaledVector(sm.right, side * (c.halfWidth + 52))
    _pos.y += 16
    if (first) {
      st.body.set(_pos)
      st.prevLook.copy(_pos)
    } else {
      _tmp2.copy(_pos).sub(st.prevLook).divideScalar(dt)
      st.body.step(_pos, 5.5, 5.5, dt, _tmp2)
    }
    st.prevLook.copy(_pos)
    out.pos.copy(st.body.x)

    _look.copy(t.position).addScaledVector(_fwd, 14 + speedN * 18)
    _look.y += 1.6
    if (first) {
      st.lookS.set(_look)
      st.prevAimPos.copy(_look)
    } else {
      _tmp2.copy(_look).sub(st.prevAimPos).divideScalar(dt)
      st.lookS.step(_look, 30, 30, dt, _tmp2)
    }
    st.prevAimPos.copy(_look)
    out.look.copy(st.lookS.x)

    const dist = out.pos.distanceTo(t.position)
    const want = clamp(
      THREE.MathUtils.radToDeg(2 * Math.atan(26 / dist)),
      21,
      42,
    )
    out.fov = first ? st.fovS.set(want) : st.fovS.step(want, 8, dt, 0, 1)
    out.roll = 0
    out.focus = dist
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

  // compose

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
    // Two independent channels: `shake` is discrete impact energy, `roadShake`
    // is continuous surface excitation. They use different frequency sets so
    // they never beat against each other.
    const sc = p.shakeScale
    const impact = this.shake * sc
    const road = this.roadShake * sc
    const T = this.time
    const ix = fbm1(T * 21.0) * impact
    const iy = fbm1(T * 18.3 + 7.7) * impact
    const iz = fbm1(T * 15.1 + 3.1) * impact
    const rx = (fbm1(T * 9.3 + 41.0) * 0.7 + fbm1(T * 27.7) * 0.3) * road
    const ry = (fbm1(T * 11.7 + 63.0) * 0.7 + fbm1(T * 31.3) * 0.3) * road

    const posAmp = 0.028
    const rotAmp = 0.0075

    _m.lookAt(this.position, this.lookAt, p.up)
    _q.setFromRotationMatrix(_m)

    this.camera.position.copy(this.position)
    this.camera.quaternion.copy(_q)
    // Positional shake in the camera's own frame keeps it readable at any FOV.
    this.camera.translateX((ix * 0.9 + rx * 0.5) * posAmp)
    this.camera.translateY((iy * 0.9 + ry * 0.5) * posAmp)
    this.camera.translateZ(iz * posAmp * 0.5)

    this.roll = lerp(this.roll, p.roll, 1 - Math.exp(-dt * 9))
    this.camera.rotateX((iy * 1.1 + ry) * rotAmp)
    this.camera.rotateY((ix * 1.1 + rx) * rotAmp)
    this.camera.rotateZ(this.roll + (iz * 0.6 + rx * 0.4) * rotAmp * 1.4)

    if (Math.abs(this.camera.fov - this.fov) > 0.005) {
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
  }
}

// --------------------------------------------------------------------------
