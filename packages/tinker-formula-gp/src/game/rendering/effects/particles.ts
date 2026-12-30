import { assets } from 'tinker-share/lib/models/assets'
import { swirlNormal } from 'tinker-share/textures/masks/swirlNormal'
import { debris } from 'tinker-share/textures/sprites/debris'
import { smokePuff } from 'tinker-share/textures/sprites/smokePuff'
import { SmokeRibbon } from './smokeRibbon'
/** Particle emission: smoke, dust, sparks and marbles. */
import * as THREE from 'three'
import { makeRng, hashSeed, type Rng } from 'tinker-share/lib/textures/noise'
import { clamp } from 'tinker-share/lib/math'
import type {
  DebrisOptions,
  DustOptions,
  HeatHazeOptions,
  LockupHazeOptions,
  MarblesOptions,
  ParticleCar,
  ParticleCircuit,
  ParticlesOptions,
  ParticlesPostFX,
  SmokeOptions,
  SparksOptions,
} from './particleTypes'
import { Pool } from './particlePool'
import type { VehicleSurface } from '../../car/vehicle'
import glowVert from '../shaders/particles/glow.vert?raw'
import glowFrag from '../shaders/particles/glow.frag?raw'

// -- Spark glow --

const GLOW_LEN = 4.4 // metres of road behind the diffuser
const GLOW_WIDE = 2.6 // metres across at its widest

interface GlowCandidate {
  x: number
  y: number
  z: number
  yaw: number
  w: number
  key: number
}

type GlowSlot = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>

/** Flat additive road glow under the strongest spark showers, which additive
 * billboards alone cannot light. Each of three slots is one draw call; a 55 mm
 * lift and negative polygonOffset avoid z-fighting, and transparency keeps it
 * out of the G-buffer so AO, DOF and motion-blur depth stay clean. */
class SparkGlow {
  geometry: THREE.PlaneGeometry
  slots: GlowSlot[]
  _cand: GlowCandidate[]
  _n: number

  constructor(scene: THREE.Scene, slots = 3) {
    // Local XZ plane: x across the car, +v initially toward -Z. Because the car
    // also faces -Z, rotateY(PI) reverses +v so the patch trails it.
    const g = new THREE.PlaneGeometry(GLOW_WIDE, GLOW_LEN, 1, 1)
    g.rotateX(-Math.PI / 2)
    g.rotateY(Math.PI)
    this.geometry = g

    this.slots = []
    for (let i = 0; i < slots; i++) {
      const m = new THREE.ShaderMaterial({
        vertexShader: glowVert,
        fragmentShader: glowFrag,
        uniforms: {
          uColour: { value: new THREE.Color(1.0, 0.4, 0.11) },
          uIntensity: { value: 0 },
          uFogDensity: { value: 0 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        toneMapped: false,
      })
      const mesh = new THREE.Mesh(g, m)
      mesh.frustumCulled = false
      mesh.visible = false
      mesh.renderOrder = 19
      mesh.userData.excludeFromGBuffer = true
      mesh.matrixAutoUpdate = false
      scene.add(mesh)
      this.slots.push(mesh)
    }

    // Fixed-size candidate list — emission must never allocate.
    this._cand = []
    for (let i = 0; i < 12; i++)
      this._cand.push({ x: 0, y: 0, z: 0, yaw: 0, w: 0, key: 0 })
    this._n = 0
  }

  request(
    pos: THREE.Vector3,
    yaw: number,
    w: number,
    camera: THREE.PerspectiveCamera | null,
  ): void {
    if (this._n >= this._cand.length) return
    const c = this._cand[this._n++]
    const back = GLOW_LEN * 0.5
    c.x = pos.x + Math.sin(yaw) * back
    c.y = pos.y
    c.z = pos.z + Math.cos(yaw) * back
    c.yaw = yaw
    c.w = w
    // Rank by screen presence, not raw strength; 12 m is the chase camera's
    // standoff.
    let d = 12
    if (camera) d = Math.max(6, camera.position.distanceTo(pos))
    c.key = w * (12 / d)
  }

  /** Assign the queued showers to slots. Call once per frame, after emission. */
  commit(fogDensity: number, wet: boolean): void {
    const n = this._n
    const cand = this._cand
    // Partial selection sort — n is at most 12.
    for (let s = 0; s < this.slots.length; s++) {
      const mesh = this.slots[s]
      if (s >= n) {
        mesh.visible = false
        continue
      }
      let best = s
      for (let i = s + 1; i < n; i++) if (cand[i].key > cand[best].key) best = i
      if (best !== s) {
        const t = cand[s]
        cand[s] = cand[best]
        cand[best] = t
      }
      const c = cand[s]
      mesh.position.set(c.x, c.y, c.z)
      mesh.rotation.set(0, c.yaw, 0)
      mesh.scale.set(wet ? 0.62 : 1, 1, wet ? 0.72 : 1)
      mesh.updateMatrix()
      mesh.material.uniforms.uIntensity.value = c.w * (wet ? 0.32 : 1)
      mesh.material.uniforms.uFogDensity.value = fogDensity
      mesh.visible = true
    }
    this._n = 0
  }

  hide(): void {
    for (const m of this.slots) m.visible = false
    this._n = 0
  }

  dispose(): void {
    for (const m of this.slots) {
      m.parent?.remove(m)
      m.material.dispose()
    }
    this.geometry.dispose()
    this.slots.length = 0
  }
}

// -- Particles --

const _p = new THREE.Vector3()
const _v = new THREE.Vector3()
const _q = new THREE.Vector3()
// Callers pass module-level scratch as input, so emitters must never overwrite
// an origin vector while still reading it.
const _sp = new THREE.Vector3()
const _sv = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _rgt = new THREE.Vector3()
const _cam = new THREE.Vector3()
const _sun = new THREE.Vector3()
const _tmp = new THREE.Vector3()
const _res = new THREE.Vector2()
const _amb = new THREE.Color()

/** Dust/dirt albedo per surface, multiplied by scene lighting in the shader. */
const SURFACE_DUST: Record<VehicleSurface, readonly number[]> = {
  track: [0.3, 0.295, 0.285],
  kerb: [0.36, 0.34, 0.33],
  runoff: [0.44, 0.42, 0.39],
  gravel: [0.62, 0.48, 0.32],
  grass: [0.38, 0.33, 0.27],
}

const OFF_TRACK_DUST = {
  runoff: { rate: 0.34, density: 0.85, rise: 1 },
  gravel: { rate: 0.55, density: 1.15, rise: 1 },
  grass: { rate: 0.1, density: 0.45, rise: 0.4 },
}
/**
 * Four titanium skid contact points sit in the 1.0 m plank as two strips
 * ~0.30 m either side of centre in front/rear pairs; `wr`/`tr` bilinearly read
 * each skid's suspension travel from `[FL,FR,RL,RR]` (compression positive,
 * axle z -1.62/+1.98, contact x -0.80/+0.80), so roll digs the outside skid in
 * and lifts the inside, and `bite` is the travel that reaches tarmac with the
 * car's 28 mm front / 78 mm rear rake.
 *
 * Calibrated against the suspension rates and aero map: bite must sit 1-2 mm
 * under straight-line p50 and 3 mm over mid-corner p99, keeping the DRS
 * straight 1-4 mm inside both bites and mid-corner 3-4 mm clear.
 */
interface SkidStation {
  z: number
  x: number
  wr: number
  tr: number
  bite: number
}

const SKID: readonly SkidStation[] = [
  { z: -0.95, x: -0.3, wr: 0.186, tr: 0.3125, bite: 0.0176 },
  { z: -0.95, x: 0.3, wr: 0.186, tr: 0.6875, bite: 0.0176 },
  { z: 1.55, x: -0.3, wr: 0.881, tr: 0.3125, bite: 0.0222 },
  { z: 1.55, x: 0.3, wr: 0.881, tr: 0.6875, bite: 0.0222 },
]
/** The suspension model assumes a smooth road; two irrational-ratio wavelengths
 * (23.7 m and 8.3 m) on arc length at ±0.55 mm break constant-depth skid drag
 * and lock flicker to ground position, not time. */
const BUMP_AMP = 0.00055
function roadBump(s: number): number {
  return (
    (Math.sin(s * 0.2651) * 0.62 + Math.sin(s * 0.757 + 2.1) * 0.38) * BUMP_AMP
  )
}
/** FogExp2 carries a density; plain Fog does not (treated as 0). */
function fogDensityOf(fog: THREE.Fog | THREE.FogExp2 | null): number {
  return fog && 'density' in fog ? fog.density : 0
}
/** Plank intrusion in metres for a full-strength strike. */
const SKID_SATURATE = 0.0016
/** Strike decay after the skid lifts, 1/s; at 20 a strike lasts ~120 ms. */
const SKID_DECAY = 20
/** Upper bound on one strike, so an impact flash cannot drain the pool. */
const SKID_MAX = 1.6
/** Kerb stands this far proud, so skids bite earlier; 20 mm sparks when a car
 * straddles the inside kerb, while a real sawtooth rises 40-50 mm. */
const KERB_PROUD = 0.02

const GRAVEL_CHIP = [0.5, 0.4, 0.28] as const
const TURF_BLADE = [0.16, 0.21, 0.078] as const
const TURF_SOIL = [0.21, 0.15, 0.087] as const
const TURF_WET_SOIL = [0.12, 0.088, 0.052] as const

interface CarState {
  id: number
  pos: THREE.Vector3
  kerb: number
  skid: Float32Array
  strike: Float32Array
  skidReady: boolean
  glow?: number
}

export class Particles {
  scene: THREE.Scene
  rng: Rng
  time: number
  windX: number
  windZ: number
  playerIndex: number

  tarmacShimmer: number

  speedStreaks: number
  sunScale: number
  ambientScale: number
  smoke: Pool
  dust: Pool
  spark: Pool
  debris: Pool
  haze: Pool
  wind: Pool
  pools: Pool[]
  renderer: THREE.WebGLRenderer | null = null
  camera: THREE.PerspectiveCamera | null = null
  postfx: ParticlesPostFX | null = null
  _textures: THREE.DataTexture[]

  _glow: SparkGlow
  wet = false
  _ribbon: SmokeRibbon
  _carState: Map<ParticleCar, CarState>
  _teleport: boolean
  _speed01: number
  _playerPos: THREE.Vector3
  _shimmerAcc: number
  _windAcc: number
  _refractOK: boolean
  _camVel: THREE.Vector3
  _camPrev: THREE.Vector3
  _camPrevValid: boolean
  _sceneCopy: THREE.WebGLRenderTarget | null = null
  _sunLight: THREE.DirectionalLight | null = null
  _hemi: THREE.HemisphereLight | null = null

  constructor(scene: THREE.Scene, o: ParticlesOptions = {}) {
    this.scene = scene
    this.rng = makeRng(hashSeed('particles'))
    this.time = 0
    this.windX = 0.9
    this.windZ = -0.4
    this.playerIndex = o.playerIndex ?? 0

    this.tarmacShimmer = o.tarmacShimmer ?? 1

    this.speedStreaks = o.speedStreaks ?? 1

    const puff = assets.texture('effects/smoke', smokePuff.create).clone()
    const chips = assets.texture('effects/debris', debris.create).clone()
    const swirl = assets.texture('effects/swirl', swirlNormal.create).clone()
    this._textures = [puff, chips, swirl]

    const A = THREE.AdditiveBlending
    const N = THREE.NormalBlending

    this.smoke = new Pool(scene, {
      count: o.maxSmoke ?? 900,
      map: puff,
      atlas: 2,
      blending: N,
      opacity: 1.0,
      fadeIn: 0.08,
      fadeOut: 0.24,
      spin: 0.9,
      soft: 1.2,
      sorted: false,
      maxPx: 240,
      turbulence: 1.7,
      turbScale: 0.3,
      wind: 1,
      growDecay: 1.15,
      defines: ['LIT', 'SOFT', 'ERODE'],
      renderOrder: 20,
    })
    this._ribbon = new SmokeRibbon(scene, puff)

    this.dust = new Pool(scene, {
      count: o.maxDust ?? 1400,
      map: puff,
      atlas: 2,
      blending: N,
      opacity: 1.0,
      fadeIn: 0.06,
      fadeOut: 0.26,
      spin: 0.8,
      soft: 0.9,
      sorted: true,
      maxPx: 240,
      turbulence: 1.1,
      turbScale: 0.5,
      wind: 0.7,
      growDecay: 1.4,
      defines: ['LIT', 'SOFT', 'ERODE'],
      renderOrder: 20,
    })

    this.spark = new Pool(scene, {
      // 12000 slots hold the player's shower (~5900 live) plus nearby cars; 20
      // scraping planks can request ~5500 sparks/s at ~0.5 s life.
      // A titanium shower is hundreds of fine chips, so grain is a
      // sampling-density problem, not colour. The 0.0035 s sprite streak
      // composes with post motion blur: post follows tarmac at 93 m/s rather
      // than the ~35 m/s chips and alone over-smears ~2.7x, while 18 px leaves
      // the composite at the distance a chip actually travelled.
      count: o.maxSpark ?? 12000,
      map: puff,
      atlas: 2,
      blending: A,
      opacity: 1.0,
      fadeIn: 0.02,
      fadeOut: 0.52,
      soft: 0.06,
      stretch: 0.0035,
      bounce: 0.42,
      camRel: 1,
      maxStreak: 18,
      maxPx: 11,
      defines: ['STRETCH', 'EMBER', 'SOFT', 'ADDITIVE'],
      renderOrder: 22,
    })

    this.debris = new Pool(scene, {
      count: o.maxDebris ?? 500,
      map: chips,
      atlas: 2,
      blending: N,
      opacity: 1.0,
      fadeIn: 0.01,
      fadeOut: 0.8,
      spin: 3.5,
      soft: 0.25,
      bounce: 0.3,
      depthWrite: true,
      defines: ['CHIP', 'LIT', 'SOFT'],
      renderOrder: 19,
    })

    this.haze = new Pool(scene, {
      // A refractive sprite carries a copy of the framebuffer, so maxPx 150
      // prevents a large smear. Without soft depth fade, a 2 m disc pops as its
      // depth crosses.
      count: o.maxHaze ?? 300,
      map: swirl,
      atlas: 1,
      blending: N,
      opacity: 1.0,
      fadeIn: 0.14,
      fadeOut: 0.3,
      spin: 0.4,
      refract: 0.013,
      turbulence: 0.55,
      soft: 1.6,
      maxPx: 150,
      defines: ['REFRACT', 'SOFT'],
      renderOrder: 23,
    })

    this.wind = new Pool(scene, {
      count: o.maxWind ?? 420,
      map: puff,
      atlas: 2,
      blending: A,
      opacity: 0.0,
      fadeIn: 0.14,
      fadeOut: 0.3,
      soft: 0.6,
      stretch: 0.055,
      maxStreak: 70,
      defines: ['STRETCH', 'SOFT', 'ADDITIVE'],
      renderOrder: 22,
    })

    this.pools = [
      this.debris,
      this.smoke,
      this.dust,
      this.spark,
      this.wind,
      this.haze,
    ]

    this._glow = new SparkGlow(scene, 3)

    this._carState = new Map<ParticleCar, CarState>()
    this._teleport = false
    this._speed01 = 0
    this._playerPos = new THREE.Vector3()
    this._shimmerAcc = 0
    this._windAcc = 0
    this._refractOK = false
    this._camVel = new THREE.Vector3()
    this._camPrev = new THREE.Vector3()
    this._camPrevValid = false

    this.sunScale = o.sunScale ?? 0.34
    this.ambientScale = o.ambientScale ?? 0.8
  }

  // -- render context --

  /** Wire up renderer-dependent features; without this, soft depth fade and
   * heat refraction are lost. The depth source is GTAOPass's `depthTexture`,
   * which hides `isPoints` and is opaque-only and stale. */
  attachRenderer(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    postfx: ParticlesPostFX | null = null,
  ): this {
    this.renderer = renderer
    this.camera = camera
    this.postfx = postfx
    this._initRefraction()
    return this
  }

  _initRefraction(): void {
    if (!this.renderer || this._sceneCopy) return
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    try {
      this._sceneCopy = new THREE.WebGLRenderTarget(
        Math.max(2, s.x),
        Math.max(2, s.y),
        {
          type: THREE.HalfFloatType,
          format: THREE.RGBAFormat,
          colorSpace: THREE.LinearSRGBColorSpace,
          depthBuffer: false,
          stencilBuffer: false,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
        },
      )
      this.renderer.initRenderTarget(this._sceneCopy!)
      this.haze.material.uniforms.uScene.value = this._sceneCopy.texture
      // Copy the framebuffer just before haze sprites draw so the car and track
      // are present.
      this.haze.points.onBeforeRender = (renderer) => {
        if (!this._refractOK || this.haze.live === 0) return
        const rt = renderer.getRenderTarget()
        if (rt && rt.samples > 0) return // MSAA FBOs cannot be blitted
        try {
          renderer.copyFramebufferToTexture(this._sceneCopy!.texture)
        } catch {
          this._refractOK = false
        }
      }
      this._refractOK = true
    } catch {
      this._refractOK = false
    }
  }

  _resizeRefraction(w: number, h: number): void {
    if (!this._sceneCopy) return
    if (w === this._sceneCopy.width && h === this._sceneCopy.height) return
    this._sceneCopy.setSize(Math.max(2, w), Math.max(2, h))
    try {
      this.renderer!.initRenderTarget(this._sceneCopy!)
    } catch {
      this._refractOK = false
    }
  }

  // -- emission --

  _j(v: number, amount: number): number {
    return v + (this.rng() - 0.5) * amount
  }

  /** Tyre smoke: `colour` overrides tint, `density` (0..1) scales opacity and
   * lifetime, `rise` buoyancy. */
  emitSmoke(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: SmokeOptions = {},
  ): void {
    const n = this._count(amount)
    const col = o.colour ?? [0.8, 0.805, 0.82]
    const density = o.density ?? 1
    const scale = o.scale ?? 1
    for (let i = 0; i < n; i++) {
      const r = this.rng()
      _sp.set(this._j(pos.x, 0.34), pos.y + r * 0.14, this._j(pos.z, 0.34))
      _sv.set(
        this._j(vel.x, 3.0),
        (o.rise ?? 1.0) * (0.7 + this.rng() * 1.5),
        this._j(vel.z, 3.0),
      )
      this.smoke.spawn(_sp, _sv, {
        size: (0.15 + this.rng() * 0.16) * scale,
        grow: (1.5 + this.rng() * 1.2) * scale,
        lifetime: (1.2 + this.rng() * 1.3) * (0.6 + density * 0.65),
        colour: col,
        // The puff atlas's soft knee tops out below 1, so keep per-puff alpha low for smooth layering.
        alpha: (0.17 + this.rng() * 0.14) * density,
        seed: this.rng(),
        drag: 1.35,
        gravity: 0.3,
      })
    }
  }

  /** Lockup haze anchored in world space, so the car drives out of its own
   * pale-blue cloud. */
  emitLockupHaze(
    pos: THREE.Vector3,
    amount: number,
    o: LockupHazeOptions = {},
  ): void {
    const n = this._count(amount)
    for (let i = 0; i < n; i++) {
      _sp.set(
        this._j(pos.x, 1.0),
        pos.y + 0.12 + this.rng() * 0.5,
        this._j(pos.z, 1.0),
      )
      _sv.set(this._j(0, 1.1), 0.3 + this.rng() * 0.55, this._j(0, 1.1))
      this.smoke.spawn(_sp, _sv, {
        size: 0.42 + this.rng() * 0.48,
        grow: 1.1 + this.rng() * 0.85,
        lifetime: 2.6 + this.rng() * 2.2,
        colour: o.colour ?? [0.66, 0.72, 0.88],
        alpha: 0.05 + this.rng() * 0.045,
        seed: this.rng(),
        drag: 0.55,
        gravity: 0.16,
      })
    }
  }

  /** Surface dirt: `surface` selects colour and `size`/`grow`/`lifetime` scale
   * the plume for a runoff cloud versus a clean-lap film. */
  emitDust(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: DustOptions = {},
  ): void {
    const n = this._count(amount)
    const col = o.colour ?? SURFACE_DUST[o.surface ?? 'runoff']
    const size = o.size ?? 0.14
    const grow = o.grow ?? 1.2
    const life = o.lifetime ?? 1.4
    // Excursions throw dust upward; a clean-lap film stays low instead of
    // climbing ~1.3 m into mid-air.
    const rise = o.rise ?? 1.0
    const stride = o.stride ?? 0
    let tx = 0,
      tz = 0
    if (o.tangent && stride > 0) {
      const m = Math.hypot(o.tangent.x, o.tangent.z) || 1
      tx = o.tangent.x / m
      tz = o.tangent.z / m
    }
    for (let i = 0; i < n; i++) {
      // Spread puffs back along the wheel's frame step so high-speed dust
      // forms a continuous plume instead of discrete clumps every ~1.5 m.
      const back = stride > 0 ? this.rng() * stride : 0
      _sp.set(
        this._j(pos.x - tx * back, 0.24),
        pos.y + this.rng() * 0.12,
        this._j(pos.z - tz * back, 0.24),
      )
      _sv.set(
        this._j(vel.x, 3.6),
        rise * (1.0 + this.rng() * 2.4),
        this._j(vel.z, 3.6),
      )
      this.dust.spawn(_sp, _sv, {
        size: size + this.rng() * size * 1.55,
        grow: grow * (1 + this.rng() * 0.9),
        lifetime: life * (1 + this.rng() * 1.05),
        colour: col,
        alpha: (0.24 + this.rng() * 0.2) * (o.density ?? 1),
        seed: this.rng(),
        drag: 1.5,
        gravity: -0.9,
      })
    }
  }

  /** Titanium plank/kerb sparks: stretched, black-body cooled and bouncing.
   * `vel` is the WORLD launch velocity (for plank sparks a fraction of car
   * velocity, not relative), and `tangent` biases the launch cone into a flat
   * fan. */
  emitSparks(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: SparksOptions = {},
  ): void {
    const n = this._count(amount)
    const floor = o.floor ?? pos.y
    const spread = o.spread ?? 6.0
    const rise = o.rise ?? 3.0
    // Across-track axis: perpendicular to travel, in the ground plane.
    let ax = 1,
      az = 0,
      tx = 0,
      tz = 0
    if (o.tangent) {
      ax = o.tangent.z
      az = -o.tangent.x
      const m = Math.hypot(ax, az) || 1
      ax /= m
      az /= m
      tx = o.tangent.x / m
      tz = o.tangent.z / m
    }
    // Sub-frame emission: at 93 m/s the car covers 1.55 m in a 1/60 step, so a
    // single spawn point clumps the shower 1.55 m apart.
    const stride = o.stride ?? 0
    for (let i = 0; i < n; i++) {
      const across = (this.rng() - 0.5) * (o.jitter ?? 0.3)
      const back = this.rng() * stride
      _sp.set(
        pos.x + ax * across - tx * back,
        pos.y + this.rng() * 0.02,
        pos.z + az * across - tz * back,
      )
      // Lateral kick is bimodal so the shower does not collapse into two
      // parallel ribbons: about one chip in seven catches an edge and flies
      // wide.
      const w = this.rng() - 0.5
      const s = (Math.abs(w) < 0.43 ? w * 0.55 : w * 2.0) * spread
      // Rise is bimodal: most chips skitter flat and the rest take the full
      // range, avoiding a uniform fountain.
      const hop = this.rng()
      const up = (hop < 0.78 ? hop * 0.26 : 0.2 + (hop - 0.78) * 3.6) * rise
      // Vary launch speed so the batch does not stay in lockstep as two solid
      // additive jets.
      const kv = 0.72 + this.rng() * 0.46
      _sv.set(vel.x * kv + ax * s, up, vel.z * kv + az * s)
      // Skew size and life so chip widths vary widely rather than drawing at a
      // uniform scale.
      const rs = this.rng()
      const rl = this.rng()
      this.spark.spawn(_sp, _sv, {
        size: 0.0075 + rs * rs * 0.014,
        grow: -0.0015,
        lifetime: 0.2 + rl * rl * 0.62,
        colour: o.colour ?? [1, 1, 1],
        // Skew brightness with r^1.7 over 0.22..0.98 (4.5:1) to suggest chips
        // of different mass instead of one uniform brightness.
        alpha: 0.22 + Math.pow(this.rng(), 1.7) * 0.76,
        // Real gravity and a flatter launch keep the fan in the road plane; a
        // chase camera foreshortens the longitudinal component.
        seed: this.rng(),
        drag: o.drag ?? 0.85,
        gravity: -9.81,
        floor,
      })
    }
  }

  emitDebris(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: DebrisOptions = {},
  ): void {
    const n = this._count(amount)
    const floor = o.floor ?? pos.y
    for (let i = 0; i < n; i++) {
      _sp.set(
        this._j(pos.x, o.jitter ?? 0.25),
        pos.y + 0.04 + this.rng() * 0.1,
        this._j(pos.z, o.jitter ?? 0.25),
      )
      _sv.set(
        this._j(vel.x, o.spread ?? 5),
        (o.rise ?? 2.5) + this.rng() * 3.5,
        this._j(vel.z, o.spread ?? 5),
      )
      this.debris.spawn(_sp, _sv, {
        size: (o.size ?? 0.03) * (0.6 + this.rng() * 0.9),
        grow: 0,
        lifetime: o.lifetime ?? 1.4 + this.rng() * 1.6,
        colour: o.colour ?? GRAVEL_CHIP,
        alpha: 1,
        seed: this.rng(),
        drag: o.drag ?? 0.3,
        gravity: -16,
        floor,
      })
    }
  }

  private emitTurfClippings(
    pos: THREE.Vector3,
    floor: number,
    speed: number,
    lateralSpeed: number,
    side: number,
    shear: number,
    lod: number,
    dt: number,
  ): void {
    const amount = Math.min(140, speed * (0.95 + 2.2 * shear)) * lod * dt
    const count = this._count(amount)
    for (let i = 0; i < count; i++) {
      const blade = this.rng() < (this.wet ? 0.43 : 0.73)
      const back = Math.min(speed * dt, 0.7) * this.rng()
      _sp
        .set(pos.x, floor + this.rng.range(0.035, 0.08), pos.z)
        .addScaledVector(_fwd, -back)
        .addScaledVector(_rgt, this.rng.range(-0.13, 0.13))
      _sv
        .copy(_fwd)
        .multiplyScalar(-Math.min(13, speed * this.rng.range(0.11, 0.21)))
        .addScaledVector(
          _rgt,
          side * this.rng.range(0.2, 1.0) -
            clamp(lateralSpeed * 0.26, -4, 4) +
            this.rng.range(-0.55, 0.55),
        )
      _sv.y = this.rng.range(0.45, 1.25) + shear * this.rng.range(0.25, 1.0)
      this.debris.spawn(_sp, _sv, {
        size: blade
          ? this.rng.range(0.025, 0.048)
          : this.rng.range(0.013, 0.034),
        lifetime: this.rng.range(0.28, 0.55) + shear * 0.12,
        colour: blade ? TURF_BLADE : this.wet ? TURF_WET_SOIL : TURF_SOIL,
        alpha: this.rng.range(0.78, 1),
        // Debris atlas cells 2 and 1 are the grass blade and angular clod.
        seed: ((blade ? 2 : 1) + this.rng()) / 4,
        drag: blade ? 3.8 : 1.55,
        gravity: -9.81,
        floor: floor + 0.012,
      })
    }
  }

  emitMarbles(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: MarblesOptions = {},
  ): void {
    this.emitDebris(pos, vel, amount, {
      colour: [0.075, 0.072, 0.07],
      size: 0.024,
      spread: 3.2,
      rise: 1.6,
      lifetime: 2.4 + this.rng() * 1.6,
      floor: o.floor,
      drag: 0.5,
    })
  }

  emitHeatHaze(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: HeatHazeOptions = {},
  ): void {
    if (!this._refractOK) return
    const n = this._count(amount)
    for (let i = 0; i < n; i++) {
      _sp.set(
        this._j(pos.x, o.jitter ?? 0.18),
        pos.y + this.rng() * 0.12,
        this._j(pos.z, o.jitter ?? 0.18),
      )
      _sv.set(
        this._j(vel.x, 1.6),
        (o.rise ?? 1.2) + this.rng() * 1.0,
        this._j(vel.z, 1.6),
      )
      this.haze.spawn(_sp, _sv, {
        size: o.size ?? 0.16 + this.rng() * 0.2,
        grow: o.grow ?? 0.55,
        lifetime: o.lifetime ?? 0.7 + this.rng() * 0.7,
        colour: o.colour ?? [1, 1, 1],
        alpha: o.alpha ?? 1,
        seed: this.rng(),
        drag: 1.1,
        gravity: 0.5,
      })
    }
  }

  /** Fractional amounts accumulate probabilistically so low rates still emit. */
  _count(amount: number): number {
    if (amount <= 0) return 0
    const n = Math.floor(amount)
    return n + (this.rng() < amount - n ? 1 : 0)
  }

  // -- car-driven emission --

  driveFromCar(car: ParticleCar, dt: number, circuit: ParticleCircuit): void {
    const v = car.vehicle
    const speed = v.speed

    // A capture or reset teleports the field; drop the stale trail once.
    let st = this._carState.get(car)
    if (!st) {
      st = {
        id: this._carState.size,
        pos: new THREE.Vector3().copy(v.position),
        kerb: 0,

        skid: new Float32Array(4),
        strike: new Float32Array(4),
        skidReady: false,
      }
      this._carState.set(car, st)
    }
    const moved = st.pos.distanceToSquared(v.position)
    st.pos.copy(v.position)
    if (moved > 36) {
      // Moving > 6 m in one 1/60 step is a restage; differencing travel across
      // it would read as a 100 m/s floor strike.
      st.skidReady = false
      st.strike.fill(0)
      if (!this._teleport) {
        this._teleport = true
        this.reset()
      }
      return
    }

    if (speed < 0.8) return

    // Distance LOD: cars the camera cannot see do not need a full FX budget.
    let lod = 1
    if (this.camera) {
      const d = this.camera.position.distanceTo(v.position)
      if (d > 220) return
      lod = d > 130 ? 0.18 : d > 70 ? 0.5 : 1
    }

    if (car.index === this.playerIndex) {
      this._playerPos.copy(v.position)
      this._speed01 = clamp(speed / 88, 0, 1)
    }

    const yaw = v.yaw
    _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw))
    _rgt.set(Math.cos(yaw), 0, -Math.sin(yaw))

    // Track width is local, not global: each corner's `sample.width` (6.2-7.6
    // m) defines where circuit.js lays kerb, verge and run-off, so using the
    // global halfWidth would misplace emissions.
    const sample = circuit.samples?.[circuit.sampleIndex(v.trackS)]
    const hw = sample && sample.width > 0 ? sample.width : circuit.halfWidth
    const lat = Math.abs(v.trackLateral ?? 0)

    const groundY = v.position.y
    const speedFade = clamp((speed - 8) / 18, 0, 1)
    const backwash = -speed * 0.24

    // --- rear tyres ---
    for (let i = 2; i < 4; i++) {
      const surface = v.wheelSurface[i]
      const side = i === 2 ? -1 : 1
      _p.copy(v.position)
        .addScaledVector(_fwd, -1.98)
        .addScaledVector(_rgt, side * 0.8)
      _p.y += 0.1
      _v.copy(_fwd)
        .multiplyScalar(backwash)
        .addScaledVector(_rgt, side * speed * 0.05)

      const spin = clamp(v.slipRatio[i] - 0.22, 0, 1.4)
      const slide = clamp(Math.abs(v.slipAngle[i]) - 0.14, 0, 0.8)
      const heat = spin * 1.5 + slide * 2.2

      if (surface === 'track' || surface === 'kerb') {
        if (!this.wet && heat > 0.02) {
          this._ribbon.emit(
            `${st.id}-r${i}`,
            _p.x,
            _p.y + 0.04,
            _p.z,
            0.38 + clamp(heat, 0, 1) * 0.32,
            clamp(heat * 1.35 * speedFade, 0, 1),
            1.3 + clamp(heat, 0, 1) * 0.65,
          )
          const amt = heat * 26 * speedFade * lod * dt * 60
          this.emitSmoke(_p, _v, amt, {
            density: clamp(0.32 + heat * 1.35, 0, 1.3),
            scale: 1 + clamp(heat, 0, 1) * 0.5,
            rise: 0.85,
          })
          if (heat > 0.45)
            this.emitLockupHaze(_p, heat * 1.2 * lod * dt * 60 * 0.1)
          if (heat > 0.25 && this.rng() < heat * 5 * dt) {
            this.emitMarbles(_p, _v, 1 + this.rng() * 2, { floor: groundY })
          }
        }
        // Even a clean fast lap lifts a fine film; scrub buys count and opacity
        // because the smoke heat gate only opens past peak slip. This runs for
        // every car every frame, so keep grow 0.34, lifetime 0.55 and size 0.08
        // (puffs ~1.1 m across) to protect the FX budget floor instead of
        // tuning rate.
        if (!this.wet && speed > 30 && lod > 0.4) {
          const scrub =
            clamp((Math.abs(v.slipAngle[i]) - 0.045) * 6.5, 0, 1) +
            clamp(v.slipRatio[i] - 0.1, 0, 0.4)
          this.emitDust(
            _p,
            _v,
            speed * (0.026 + 0.032 * scrub) * lod * dt * 60,
            {
              surface: 'track',
              density: 0.085 + 0.1 * scrub,
              grow: 0.42,
              lifetime: 0.62,
              size: 0.1,
              rise: 0.18 + 0.28 * scrub,
              tangent: _fwd,
              stride: speed * dt,
            },
          )
        }
      } else if (surface === 'grass') {
        const { rate, density, rise } = OFF_TRACK_DUST.grass
        if (!v.airborne) {
          const shear = clamp(heat, 0, 1)
          const floor = v.wheelContactHeight(i)
          _p.y = floor + 0.05
          this.emitDust(
            _p,
            _v,
            speed *
              rate *
              (0.12 + 0.6 * shear) *
              (this.wet ? 0.2 : 1) *
              lod *
              dt *
              60,
            {
              surface,
              density: density * 0.68,
              rise: rise * 0.55,
              size: 0.13,
              grow: 0.65,
              lifetime: 0.58,
              tangent: _fwd,
              stride: speed * dt,
            },
          )
          this.emitTurfClippings(_p, floor, speed, v.v, side, shear, lod, dt)
        }
      } else {
        const { rate, density, rise } = OFF_TRACK_DUST[surface]
        this.emitDust(_p, _v, speed * rate * lod * dt * 60, {
          surface,
          density,
          rise,
          tangent: _fwd,
          stride: speed * dt,
        })
        if (surface === 'gravel')
          this.emitDebris(_p, _v, speed * 0.1 * lod * dt * 60, {
            floor: groundY,
            size: 0.032,
            spread: 6,
            rise: 2.5,
          })
      }

      if (v.brakeTemp[i] > 620 && v.controls.brake > 0.4 && lod > 0.4) {
        _q.copy(v.position)
          .addScaledVector(_fwd, -1.98)
          .addScaledVector(_rgt, side * 0.55)
        _q.y += 0.3
        // Explicit small parcels: emitter defaults are sized for a gravel
        // excursion, not brake dust.
        this.emitDust(_q, _v, 4.5 * lod * dt * 60, {
          colour: [0.2, 0.17, 0.16],
          density: 0.34,
          size: 0.065,
          grow: 0.45,
          lifetime: 0.7,
          rise: 0.55,
        })
      }
    }

    // --- front tyres: lockups ---
    for (let i = 0; i < 2; i++) {
      const surface = v.wheelSurface[i]
      const side = i === 0 ? -1 : 1
      const lock = v.lockup[i]
      _p.copy(v.position)
        .addScaledVector(_fwd, 1.62)
        .addScaledVector(_rgt, side * 0.83)
      _p.y += 0.09
      _v.copy(_fwd).multiplyScalar(-speed * 0.16)

      if (
        !this.wet &&
        lock > 0.06 &&
        speed > 10 &&
        (surface === 'track' || surface === 'kerb')
      ) {
        this._ribbon.emit(
          `${st.id}-f${i}`,
          _p.x,
          _p.y + 0.04,
          _p.z,
          0.4 + clamp(lock, 0, 1) * 0.34,
          clamp(lock * 1.45 * speedFade, 0, 1),
          1.45 + clamp(lock, 0, 1) * 0.7,
        )
        const amt = lock * 40 * speedFade * lod * dt * 60
        this.emitSmoke(_p, _v, amt, {
          colour: [0.84, 0.855, 0.9],
          density: clamp(0.34 + lock * 1.4, 0, 1.35),
          scale: 1.1,
          rise: 0.7,
        })

        this.emitLockupHaze(_p, lock * 4.0 * lod * dt * 60 * 0.12)
        if (this.rng() < lock * 3 * dt)
          this.emitMarbles(_p, _v, 1 + this.rng() * 2, { floor: groundY })
      }
      if (v.brakeTemp[i] > 700 && v.controls.brake > 0.45 && lod > 0.4) {
        _q.copy(v.position)
          .addScaledVector(_fwd, 1.62)
          .addScaledVector(_rgt, side * 0.6)
        _q.y += 0.28
        this.emitDust(_q, _v, 5 * lod * dt * 60, {
          colour: [0.22, 0.185, 0.17],
          density: 0.38,
          size: 0.06,
          grow: 0.42,
          lifetime: 0.65,
          rise: 0.6,
        })
        this.emitHeatHaze(_q, _v, 1.2 * lod * dt * 60, {
          size: 0.1,
          alpha: 0.55,
          rise: 0.9,
          lifetime: 0.4,
        })
      }
    }

    // --- titanium skid-block sparks ---
    // Sparks are an event, not a speed curve: the plank must reach the road,
    // and a strike lasts the 60-150 ms the titanium drags. Kerb contact is
    // tested per skid: skids sit 0.30 m off centreline while the wheel is at
    // 0.80 m, and circuit.js laps the kerb's inner edge 0.10 m over the road
    // ribbon; `st.kerb` smooths the car-level gate for kerb dust and launch fan
    // so a brushed kerb cannot strobe.
    const kerbRamp =
      clamp((lat + 0.8 - (hw - 0.1)) / 0.7, 0, 1) * (lat < hw + 1.6 ? 1 : 0)
    if (kerbRamp > st.kerb) st.kerb = Math.min(kerbRamp, st.kerb + dt * 7)
    else st.kerb = Math.max(kerbRamp, st.kerb - dt * 9)
    // Signed lateral: +ve is the driver's right and car-local +X is right, so a
    // skid's offset is `trackLateral + S.x`. Only treat the narrow kerb band as
    // raised; past it (grass/gravel) there is no kerb lip.
    const carLat = v.trackLateral ?? 0
    const skidOverKerb = (sx: number): number => {
      const a = Math.abs(carLat + sx)
      return clamp((a - (hw - 0.1)) / 0.3, 0, 1) * (a < hw + 1.6 ? 1 : 0)
    }
    const isHardSurface = (surf: VehicleSurface): boolean =>
      surf === 'track' || surf === 'kerb' || surf === 'runoff'
    const skidSpeed = clamp((speed - 14) / 26, 0, 1)
    // Sample the road where the plank rides, once per car per frame; skid rows
    // are 2.5 m apart and share the bump.
    const bump = roadBump(v.trackS ?? 0)

    let glowStrike = 0,
      glowX = 0

    for (let k = 0; k < 4; k++) {
      const S = SKID[k]
      const colL = v.suspension[0] * (1 - S.wr) + v.suspension[2] * S.wr
      const colR = v.suspension[1] * (1 - S.wr) + v.suspension[3] * S.wr
      const travel = colL * (1 - S.tr) + colR * S.tr
      const prev = st.skid[k]
      st.skid[k] = travel
      // Collapse rate in m/s; the first frame after a (re)stage has no history.
      const closing = st.skidReady ? (travel - prev) / Math.max(dt, 1e-4) : 0

      // Titanium skid blocks only spark on hard surfaces (tarmac/kerb/paved runoff), never grass or gravel.
      const wheelIdx = (k < 2 ? 0 : 2) + (k % 2)
      const hard = isHardSurface(v.wheelSurface[wheelIdx])
      const onKerb = hard ? skidOverKerb(S.x) : 0
      const intrusion = travel - S.bite + onKerb * KERB_PROUD + bump
      // Depth sets shower width; closing speed adds the impact flash, so a
      // strike bursts and a drag trickles.
      let strike = st.strike[k] * Math.exp(-dt * SKID_DECAY)
      if (hard && intrusion > 0) {
        const depth = clamp(intrusion / SKID_SATURATE, 0, 1)
        strike = Math.min(
          SKID_MAX,
          Math.max(strike, depth * (0.4 + 1.6 * clamp(closing / 0.18, 0, 1))),
        )
      }
      st.strike[k] = strike
      if (!hard || strike < 0.08 || skidSpeed <= 0) continue

      // Attach on the road under the skid itself, not the body origin.
      _p.copy(v.position).addScaledVector(_fwd, -S.z).addScaledVector(_rgt, S.x)
      _p.y = groundY + 0.01
      // A scraped chip leaves moving with the car then air-brakes, so its world
      // velocity is a forward-decaying fraction of the car's.
      _v.copy(_fwd)
        .multiplyScalar(v.u * 0.62)
        .addScaledVector(_rgt, v.v * 0.62)
      // `strike` runs 0.4 for a drag up to `SKID_MAX` for an impact; density
      // 170 emits ~190 chips/frame (~6300 alive).
      this.emitSparks(_p, _v, strike * 170 * skidSpeed * lod * dt * 60, {
        floor: groundY + 0.01,
        tangent: _fwd,
        // Plank chips launch along the floor, not sideways; a kerb throws them
        // wider.
        spread: 2.4 + onKerb * 2.6,
        rise: 0.85 + onKerb * 1.4,
        // The plank is 300 mm wide and its skid is not a point; 0.34 m matches
        // the real contact footprint.
        jitter: 0.34,
        stride: speed * dt,
      })
      glowStrike += strike * skidSpeed
      glowX += S.x * strike * skidSpeed
      if (onKerb > 0.35 && this.rng() < 8 * dt) {
        this.emitDust(_p, _v, 2, { surface: 'kerb', density: 0.5 })
      }
    }
    st.skidReady = true

    // --- bounce light under the shower ---
    // Smooth the glow keyed to the same `strike`: unfiltered, its 120 ms bursts
    // would strobe.
    st.glow = st.glow ?? 0
    const glowTarget = clamp(glowStrike * 0.62, 0, 1.25)
    st.glow +=
      (glowTarget - st.glow) * Math.min(1, dt * (glowTarget > st.glow ? 26 : 9))
    if (st.glow > 0.012 && lod > 0.45) {
      const off = glowStrike > 1e-4 ? clamp(glowX / glowStrike, -0.3, 0.3) : 0
      _q.copy(v.position)
        .addScaledVector(_fwd, -2.05)
        .addScaledVector(_rgt, off)
      // The glow is a flat quad over crowned, cambered road, so it rides 55 mm
      // above the ground under the car's CoG to clear the surface.
      _q.y = groundY + 0.055
      this._glow.request(_q, yaw, st.glow * lod, this.camera)
    }

    // --- exhaust heat haze ---
    if (lod > 0.9 && this._refractOK) {
      const throttle = v.controls.throttle ?? 0
      const plume = 0.35 + throttle * 0.9
      _p.copy(v.position).addScaledVector(_fwd, -2.52)
      _p.y += 0.47
      _v.copy(_fwd).multiplyScalar(-2.5 - speed * 0.1)
      this.emitHeatHaze(_p, _v, plume * 16 * dt, {
        size: 0.13 + throttle * 0.1,
        jitter: 0.1,
        rise: 1.6,
        grow: 0.75,
        lifetime: 0.55 + throttle * 0.35,
        alpha: 0.55 + throttle * 0.45,
      })

      if (speed < 30) {
        _p.copy(v.position).addScaledVector(_fwd, 0.2)
        _p.y += 0.62
        this.emitHeatHaze(_p, _v, 5 * dt, {
          size: 0.22,
          jitter: 0.55,
          rise: 1.1,
          alpha: 0.35,
        })
      }
    }
  }

  // -- ambient effects --

  _ambient(dt: number): void {
    if (!this.camera) return
    const cam = this.camera
    cam.getWorldDirection(_tmp)

    if (this.tarmacShimmer > 0 && this._refractOK) {
      this._shimmerAcc += dt * 11 * this.tarmacShimmer
      const n = Math.floor(this._shimmerAcc)
      this._shimmerAcc -= n
      // Shimmer is far-field: road boil appears around 100 m along a long
      // grazing hot-air path, never on the car's bonnet.
      const closing = Math.min(60, this._camVel.length() * 1.35)
      for (let i = 0; i < n; i++) {
        const dist = 58 + closing + this.rng() * 95
        _p.copy(cam.position).addScaledVector(_tmp, dist)
        _p.x += (this.rng() - 0.5) * dist * 0.24
        _p.z += (this.rng() - 0.5) * dist * 0.24
        _p.y = this._playerPos.y + 0.15 + this.rng() * 0.85
        _v.set(0, 0.35 + this.rng() * 0.35, 0)
        this.haze.spawn(_p, _v, {
          size: 0.7 + this.rng() * 1.3,
          grow: 0.45,
          lifetime: 1.1 + this.rng() * 0.9,
          colour: [1, 1, 1],
          alpha: 0.1,
          seed: this.rng(),
          drag: 0.6,
          gravity: 0.2,
        })
      }
    }

    if (this.speedStreaks > 0 && this._speed01 > 0.45) {
      const k = (this._speed01 - 0.45) / 0.55
      this._windAcc += dt * 190 * k * k * this.speedStreaks
      const n = Math.floor(this._windAcc)
      this._windAcc -= n
      const vmag = 30 + this._speed01 * 70
      for (let i = 0; i < n; i++) {
        const a = this.rng() * Math.PI * 2
        const rad = 5.0 + this.rng() * 9.0
        _p.copy(cam.position).addScaledVector(_tmp, 8 + this.rng() * 18)
        _p.x += Math.cos(a) * rad
        _p.y += Math.sin(a) * rad * 0.62
        _p.z += Math.sin(a) * rad * 0.5
        _v.copy(_tmp).multiplyScalar(-vmag)
        this.wind.spawn(_p, _v, {
          size: 0.01 + this.rng() * 0.014,
          grow: 0,
          lifetime: 0.28 + this.rng() * 0.22,
          colour: [0.72, 0.8, 0.95],
          alpha: 0.35 + this.rng() * 0.4,
          seed: this.rng(),
          drag: 0.05,
          gravity: 0,
        })
      }
      this.wind.material.uniforms.uOpacity.value = 0.16 * k
    } else {
      this.wind.material.uniforms.uOpacity.value = 0
    }
  }

  // -- frame update --

  setViewport(heightPx: number, fovDeg: number): this {
    // gl_PointSize is in DRAWING-BUFFER pixels, so fold the pixel ratio in.
    const dpr = this.renderer ? this.renderer.getPixelRatio() : 1
    const scale =
      (heightPx * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) * 0.5))
    for (const p of this.pools) p.material.uniforms.uPixelScale.value = scale
    return this
  }

  reset(): this {
    for (const p of this.pools) p.clear()
    this._glow.hide()
    this._shimmerAcc = this._windAcc = 0
    // Restage invalidates per-car trail state because skid travel is
    // differenced.
    for (const st of this._carState.values()) {
      st.skidReady = false
      st.strike.fill(0)
      st.kerb = 0
      st.glow = 0
    }
    return this
  }

  /** Finite-difference camera world velocity for streak-rendered families,
   * which smear along apparent rather than world motion. A cut or restage
   * teleports the rig, so reject >200 m/s spikes. */
  _trackCamera(dt: number): void {
    if (!this.camera || dt <= 1e-5) return
    this.camera.getWorldPosition(_cam)
    if (this._camPrevValid) {
      _q.subVectors(_cam, this._camPrev).divideScalar(dt)
      if (_q.lengthSq() > 4e4) _q.set(0, 0, 0) // > 200 m/s means a teleport
      this._camVel.lerp(_q, 0.5)
    }
    this._camPrev.copy(_cam)
    this._camPrevValid = true
  }

  update(dt: number): void {
    this._teleport = false
    this.time += dt
    this._trackCamera(dt)
    this._ambient(dt)
    this._syncLighting()
    this._glow.commit(fogDensityOf(this.scene.fog), this.wet)

    const cam = this.camera ? this.camera.position : _cam.set(0, 0, 0)
    const fog = this.scene.fog
    this._ribbon.update(
      dt,
      cam,
      fog ? fog.color : null,
      fogDensityOf(fog),
      this.windX,
      this.windZ,
    )
    for (const p of this.pools) {
      p.step(dt, this.time, this.windX, this.windZ)
      p.reindex(cam)
    }
  }

  _syncLighting(): void {
    const scene = this.scene
    if (!this._sunLight || !this._sunLight.parent) {
      const sunLight = scene.getObjectByProperty('isDirectionalLight', true)
      this._sunLight = (sunLight as THREE.DirectionalLight | undefined) ?? null
      const hemiLight = scene.getObjectByProperty('isHemisphereLight', true)
      this._hemi = (hemiLight as THREE.HemisphereLight | undefined) ?? null
    }

    let sunI = 3.0
    if (this._sunLight) {
      _sun.copy(this._sunLight.position)
      if (this._sunLight.target) _sun.sub(this._sunLight.target.position)
      _sun.normalize()
      sunI = this._sunLight.intensity
    } else {
      _sun.set(0.4, 0.85, 0.3).normalize()
    }
    if (this.camera) _sun.transformDirection(this.camera.matrixWorldInverse)

    const fog = scene.fog
    let depth: THREE.Texture | null = null
    if (this.postfx?.aoPass?.enabled)
      depth = this.postfx.aoPass.depthTexture ?? null

    let res: THREE.Vector2 | null = null
    if (this.renderer) {
      res = this.renderer.getDrawingBufferSize(_res)
      this._resizeRefraction(res.x, res.y)
    }

    // `scene.fog.color` tracks sky radiance, a cheap proxy for the ambient
    // smoke sees; the real ambient is the PMREM sky.
    if (fog) _amb.copy(fog.color).multiplyScalar(this.ambientScale)
    else if (this._hemi)
      _amb.copy(this._hemi.color).multiplyScalar(this._hemi.intensity)
    else _amb.setRGB(0.45, 0.52, 0.68)

    for (const p of this.pools) {
      const u = p.material.uniforms
      u.uSunDir.value.copy(_sun)
      if (this._sunLight) {
        // Smoke is optically thin: the direct term is a fraction of what a surface receives, or the puffs blow out white.
        u.uSunColour.value
          .copy(this._sunLight.color)
          .multiplyScalar(sunI * this.sunScale)
      }
      u.uAmbColour.value.copy(_amb)
      if (this._hemi)
        u.uGroundColour.value.copy(this._hemi.groundColor).multiplyScalar(0.8)
      if (fog) {
        u.uFogColour.value.copy(fog.color)
        u.uFogDensity.value = fogDensityOf(fog)
      } else {
        u.uFogDensity.value = 0
      }
      u.uTime.value = this.time
      u.uCamVel.value.copy(this._camVel)
      u.uDepth.value = depth
      u.uSoftOn.value = depth ? 1 : 0
      if (res) {
        u.uRes.value.set(res.x, res.y)
        u.uHalfRes.value.set(res.x * 0.5, res.y * 0.5)
      }
      if (this.camera) {
        u.uNear.value = this.camera.near
        u.uFar.value = this.camera.far
      }
    }
  }

  dispose(): void {
    for (const p of this.pools) p.dispose()
    this._ribbon.dispose()
    this._glow.dispose()
    for (const t of this._textures) t.dispose()
    this._sceneCopy?.dispose()
    this._carState.clear()
  }
}
