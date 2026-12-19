/** The particle pool: one draw call for every live particle. */
import * as THREE from 'three'
import type { ParticleSpawnOptions, PoolOptions } from './particleTypes'
import { FRAG, VERT } from './particleShaders'

const SORT_BUCKETS = 512
const SORT_RANGE = 260 // metres; anything further sorts into the far bucket

export class Pool {
  count: number
  cursor: number
  live: number
  sorted: boolean
  turbulence: number
  turbScale: number
  bounce: number
  wind: number
  growDecay: number
  pos: Float32Array
  vel: Float32Array
  size: Float32Array
  grow: Float32Array
  life: Float32Array
  rate: Float32Array
  colour: Float32Array
  seed: Float32Array
  alpha: Float32Array
  drag: Float32Array
  gravity: Float32Array
  floor: Float32Array
  phase: Float32Array
  settled: Uint8Array
  index: Uint16Array
  geometry: THREE.BufferGeometry
  material: THREE.ShaderMaterial
  points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  keys: Uint16Array | null = null
  counts: Uint32Array | null = null

  constructor(scene: THREE.Scene, o: PoolOptions) {
    const count = (this.count = o.count)
    this.cursor = 0
    this.live = 0
    this.sorted = !!o.sorted
    this.turbulence = o.turbulence ?? 0
    this.turbScale = o.turbScale ?? 0.35
    this.bounce = o.bounce ?? 0
    this.wind = o.wind ?? 0
    // Gas expands fast at birth then stalls; a constant rate gives a featureless dome.
    this.growDecay = o.growDecay ?? 0

    this.pos = new Float32Array(count * 3)
    this.vel = new Float32Array(count * 3)
    this.size = new Float32Array(count)
    this.grow = new Float32Array(count)
    this.life = new Float32Array(count).fill(1)
    this.rate = new Float32Array(count)
    this.colour = new Float32Array(count * 3)
    this.seed = new Float32Array(count)
    this.alpha = new Float32Array(count)
    this.drag = new Float32Array(count)
    this.gravity = new Float32Array(count)
    this.floor = new Float32Array(count).fill(-1e5)
    this.phase = new Float32Array(count)
    /** 1 once a particle has come to rest on `floor` — see the bounce in step(). */
    this.settled = new Uint8Array(count)

    const g = new THREE.BufferGeometry()
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage),
    )
    g.setAttribute(
      'aVel',
      new THREE.BufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage),
    )
    g.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage),
    )
    g.setAttribute(
      'aLife',
      new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage),
    )
    g.setAttribute(
      'aColour',
      new THREE.BufferAttribute(this.colour, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    )
    g.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1))
    g.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage),
    )
    this.index = new Uint16Array(count)
    g.setIndex(
      new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage),
    )
    g.setDrawRange(0, 0)
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    this.geometry = g

    const defines: Record<string, string> = {}
    for (const d of o.defines ?? []) defines[d] = ''

    this.material = new THREE.ShaderMaterial({
      defines,
      uniforms: {
        uMap: { value: o.map },
        uAtlas: { value: new THREE.Vector2(o.atlas ?? 1, o.atlas ?? 1) },
        uPixelScale: { value: 900 },
        uStretch: { value: o.stretch ?? 0 },
        uHalfRes: { value: new THREE.Vector2(800, 450) },
        uCamVel: { value: new THREE.Vector3() },
        uCamRel: { value: o.camRel ?? 0 },
        uMaxStreak: { value: o.maxStreak ?? 120 },
        uMaxPx: { value: o.maxPx ?? 0 },
        uFadeIn: { value: o.fadeIn ?? 0.1 },
        uFadeOut: { value: o.fadeOut ?? 0.45 },
        uOpacity: { value: o.opacity ?? 1 },
        uSpin: { value: o.spin ?? 0 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColour: { value: new THREE.Color(1.6, 1.5, 1.35) },
        uAmbColour: { value: new THREE.Color(0.55, 0.62, 0.78) },
        uGroundColour: { value: new THREE.Color(0.18, 0.17, 0.16) },
        uDepth: { value: null },
        uRes: { value: new THREE.Vector2(1600, 900) },
        uNear: { value: 0.25 },
        uFar: { value: 6000 },
        uSoft: { value: o.soft ?? 1.2 },
        uSoftOn: { value: 0 },
        uFogColour: { value: new THREE.Color(0.62, 0.71, 0.82) },
        uFogDensity: { value: 0.00035 },
        uScene: { value: null },
        uRefract: { value: o.refract ?? 0 },
        uTime: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: o.depthWrite ?? false,
      depthTest: true,
      blending: o.blending,
    })

    this.points = new THREE.Points(g, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = o.renderOrder ?? 20
    scene.add(this.points)

    if (this.sorted) {
      this.keys = new Uint16Array(count)
      this.counts = new Uint32Array(SORT_BUCKETS + 1)
    }
  }

  spawn(p: THREE.Vector3, v: THREE.Vector3, o: ParticleSpawnOptions): void {
    const i = this.cursor
    this.cursor = (this.cursor + 1) % this.count
    const i3 = i * 3
    this.pos[i3] = p.x
    this.pos[i3 + 1] = p.y
    this.pos[i3 + 2] = p.z
    this.vel[i3] = v.x
    this.vel[i3 + 1] = v.y
    this.vel[i3 + 2] = v.z
    this.size[i] = o.size
    this.grow[i] = o.grow ?? 0
    this.life[i] = 0
    this.rate[i] = 1 / Math.max(0.05, o.lifetime)
    this.colour[i3] = o.colour[0]
    this.colour[i3 + 1] = o.colour[1]
    this.colour[i3 + 2] = o.colour[2]
    this.seed[i] = o.seed
    this.alpha[i] = o.alpha ?? 1
    this.drag[i] = o.drag ?? 1.2
    this.gravity[i] = o.gravity ?? 0
    this.floor[i] = o.floor ?? -1e5
    this.phase[i] = o.seed * 62.83
    this.settled[i] = 0
  }

  /** Integrate one step. `t` is the running FX clock (turbulence phase). */
  step(dt: number, t: number, windX: number, windZ: number): void {
    const {
      pos,
      vel,
      life,
      rate,
      drag,
      gravity,
      size,
      grow,
      floor,
      phase,
      settled,
    } = this
    const turb = this.turbulence
    const ts = this.turbScale
    const wind = this.wind
    const gd = this.growDecay > 0 ? Math.exp(-this.growDecay * dt) : 0
    for (let i = 0; i < this.count; i++) {
      if (life[i] >= 1) continue
      life[i] += rate[i] * dt
      const i3 = i * 3
      const d = Math.exp(-drag[i] * dt)

      if (turb > 0) {
        // Cheap divergence-light swirl: three orthogonal sine lobes in world space so neighbours curl together.
        const px = pos[i3] * ts,
          py = pos[i3 + 1] * ts * 1.7,
          pz = pos[i3 + 2] * ts
        const ph = phase[i]
        const a = turb * (1 - life[i] * 0.55) * dt
        vel[i3] +=
          (Math.sin(py + t * 1.7 + ph) + 0.6 * Math.cos(pz * 2.3 - t * 1.1)) * a
        vel[i3 + 1] +=
          (Math.sin(pz + t * 1.3 + ph * 0.7) +
            0.6 * Math.cos(px * 2.1 + t * 0.9)) *
          a *
          0.7
        vel[i3 + 2] +=
          (Math.sin(px + t * 1.5 + ph * 1.3) +
            0.6 * Math.cos(py * 1.9 - t * 1.4)) *
          a
      }

      vel[i3] = vel[i3] * d + wind * windX * dt
      vel[i3 + 1] = vel[i3 + 1] * d + gravity[i] * dt
      vel[i3 + 2] = vel[i3 + 2] * d + wind * windZ * dt

      pos[i3] += vel[i3] * dt
      pos[i3 + 1] += vel[i3 + 1] * dt
      pos[i3 + 2] += vel[i3 + 2] * dt

      if (this.bounce > 0 && pos[i3 + 1] < floor[i]) {
        pos[i3 + 1] = floor[i]
        if (vel[i3 + 1] < 0) {
          vel[i3 + 1] = -vel[i3 + 1] * this.bounce
          vel[i3] *= 0.62
          vel[i3 + 2] *= 0.62
          // A spark that has stopped skipping dies quickly rather than sliding — but ONCE.
          // An unguarded `rate *= 1.9` compounded as 1.9^n and the shower was dead in 4 frames.
          if (vel[i3 + 1] < 0.5 && !settled[i]) {
            settled[i] = 1
            rate[i] *= 1.9
          }
        }
      }

      size[i] += grow[i] * dt
      if (gd > 0) grow[i] *= gd
      if (size[i] < 0.004) life[i] = 1
    }
  }

  reindex(cam: THREE.Vector3): void {
    const { life, pos, index } = this
    const n = this.count
    let live = 0

    if (!this.sorted) {
      for (let i = 0; i < n; i++) if (life[i] < 1) index[live++] = i
    } else {
      const keys = this.keys!
      const counts = this.counts!.fill(0)
      const scale = SORT_BUCKETS / SORT_RANGE
      for (let i = 0; i < n; i++) {
        if (life[i] >= 1) continue
        const i3 = i * 3
        const dx = pos[i3] - cam.x,
          dy = pos[i3 + 1] - cam.y,
          dz = pos[i3 + 2] - cam.z
        let k = (Math.sqrt(dx * dx + dy * dy + dz * dz) * scale) | 0
        if (k >= SORT_BUCKETS) k = SORT_BUCKETS - 1
        k = SORT_BUCKETS - 1 - k // bucket 0 = farthest, drawn first
        keys[i] = k
        counts[k]++
        live++
      }
      let acc = 0
      for (let b = 0; b < SORT_BUCKETS; b++) {
        const c = counts[b]
        counts[b] = acc
        acc += c
      }
      for (let i = 0; i < n; i++) if (life[i] < 1) index[counts[keys[i]]++] = i
    }

    this.live = live
    this.geometry.setDrawRange(0, live)
    if (live > 0) {
      this.geometry.index!.needsUpdate = true
      this.geometry.getAttribute('position').needsUpdate = true
      this.geometry.getAttribute('aVel').needsUpdate = true
      this.geometry.getAttribute('aSize').needsUpdate = true
      this.geometry.getAttribute('aLife').needsUpdate = true
      this.geometry.getAttribute('aColour').needsUpdate = true
      this.geometry.getAttribute('aSeed').needsUpdate = true
      this.geometry.getAttribute('aAlpha').needsUpdate = true
    }
    this.points.visible = live > 0
  }

  clear(): void {
    this.life.fill(1)
    this.live = 0
    this.geometry.setDrawRange(0, 0)
    this.points.visible = false
  }

  dispose(): void {
    this.points.parent?.remove(this.points)
    this.geometry.dispose()
    this.material.dispose()
  }
}

// -- Spark bounce light --

/**
 * SPARK BOUNCE LIGHT — additive particles add their own radiance to the frame but never
 * to the surface they skitter across, so the road under a shower needs its own flat
 * additive patch (no shadow pass, no second exposure path).
 *
 * Three slots, one draw call each, to the three strongest showers on screen. The quad
 * carries the same NEGATIVE polygonOffset the track's decals use and rides 30 mm proud;
 * `transparent` keeps it out of the G-buffer, so it cannot contaminate AO, DOF or
 * motion-blur depth.
 */
