import { createSteelMaps } from 'tinker-share/textures/materials/steel'
import * as THREE from 'three'
import clamp from 'licia/clamp'
import random from 'licia/random'
import { createSteelMaterial } from './models/steel'

const MAX_METAL = 120
const MAX_EMBERS = 96
const MAX_ALPHA = 96
const MAX_ADD = 128
const LIGHT_POOL = 4
/** Gravity for metal scraps (world units / s²). */
const METAL_GRAVITY = -24
const METAL_FADE = 1.0
/** Gravity for glowing ember sparks. */
const EMBER_GRAVITY = -18

/** Approximate sun direction in view space for lit smoke (top-down-ish camera). */
const SMOKE_SUN = new THREE.Vector3(0.25, 0.85, 0.35).normalize()

const PARTICLE_VERT = /* glsl */ `
attribute vec3 iPos;
attribute float iSize;
attribute float iRot;
attribute vec4 iCol;
attribute vec4 iMisc;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
void main() {
  vUv = uv;
  vCol = iCol;
  vMisc = iMisc;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float c = cos(iRot);
  float s = sin(iRot);
  mv.xy += mat2(c, s, -s, c) * position.xy * iSize;
  gl_Position = projectionMatrix * mv;
}
`

const PARTICLE_FRAG = /* glsl */ `
uniform vec3 uSunV;
uniform float uTime;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vn(vec2 x) {
  vec2 i = floor(x);
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
    mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  return vn(p) * 0.5 + vn(p * 2.03 + 1.7) * 0.3 + vn(p * 4.01 + 3.1) * 0.2;
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r2 = dot(p, p);
  float type = vMisc.x;
  float age = vMisc.y;
  float seed = vMisc.z;
  vec4 c = vCol;
  if (type < 0.5) {
    // Lit soft smoke / dust — noise-warped disc, not a hard sphere.
    if (r2 > 1.0) discard;
    float n = fbm(p * 1.7 + seed * 13.1 + vec2(0.0, age * 0.8));
    float a = smoothstep(1.0, 0.2, r2 + (n - 0.5) * 0.95);
    vec3 nn = normalize(vec3(p * 0.9, sqrt(max(0.0, 1.0 - r2))));
    float l = 0.38 + 0.85 * max(0.0, dot(nn, uSunV)) + 0.15 * nn.y;
    gl_FragColor = vec4(c.rgb * l * (0.7 + 0.6 * n), c.a * a);
  } else if (type < 1.5) {
    // Soft fire puff.
    if (r2 > 1.0) discard;
    float n = fbm(p * 2.3 + seed * 7.3 - vec2(0.0, uTime * 1.7));
    float a = smoothstep(1.0, 0.0, r2 + (n - 0.5) * 1.2);
    vec3 col = mix(c.rgb, c.rgb * vec3(1.4, 1.25, 1.0) * 1.8, a * a);
    gl_FragColor = vec4(col, a * c.a);
  } else {
    // Soft glow halo.
    float a = exp(-r2 * 4.5);
    gl_FragColor = vec4(c.rgb, a * c.a);
  }
}
`

interface SoftParticle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  t: number
  life: number
  s0: number
  s1: number
  rot: number
  rv: number
  c0: [number, number, number, number]
  c1: [number, number, number, number]
  type: number
  drag: number
  grav: number
  seed: number
  fin: number
}

interface SoftSpawnOpts {
  x: number
  y: number
  z: number
  vx?: number
  vy?: number
  vz?: number
  life?: number
  s0?: number
  s1?: number
  rot?: number
  rv?: number
  c0?: [number, number, number, number]
  c1?: [number, number, number, number]
  type?: number
  drag?: number
  grav?: number
  fin?: number
}

/**
 * Camera-facing soft discs (ironfrontier-style) — smoke / fire / glow.
 */
class SoftParticles {
  private readonly geo: THREE.InstancedBufferGeometry
  private readonly aPos: THREE.InstancedBufferAttribute
  private readonly aSize: THREE.InstancedBufferAttribute
  private readonly aRot: THREE.InstancedBufferAttribute
  private readonly aCol: THREE.InstancedBufferAttribute
  private readonly aMisc: THREE.InstancedBufferAttribute
  private readonly mat: THREE.ShaderMaterial
  readonly mesh: THREE.Mesh
  private readonly particles: SoftParticle[] = []
  private time = 0

  constructor(max: number, additive: boolean) {
    const base = new THREE.PlaneGeometry(1, 1)
    this.geo = new THREE.InstancedBufferGeometry()
    this.geo.index = base.index
    this.geo.setAttribute('position', base.attributes.position)
    this.geo.setAttribute('uv', base.attributes.uv)
    base.dispose()

    const mk = (name: string, size: number) => {
      const attr = new THREE.InstancedBufferAttribute(
        new Float32Array(max * size),
        size,
      )
      attr.setUsage(THREE.DynamicDrawUsage)
      this.geo.setAttribute(name, attr)
      return attr
    }
    this.aPos = mk('iPos', 3)
    this.aSize = mk('iSize', 1)
    this.aRot = mk('iRot', 1)
    this.aCol = mk('iCol', 4)
    this.aMisc = mk('iMisc', 4)
    this.geo.instanceCount = 0

    this.mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uSunV: { value: SMOKE_SUN.clone() },
        uTime: { value: 0 },
      },
    })
    this.mesh = new THREE.Mesh(this.geo, this.mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = additive ? 6 : 5
  }

  spawn(o: SoftSpawnOpts) {
    if (this.particles.length >= this.aPos.count) this.particles.shift()
    const c0 = o.c0 ?? ([1, 1, 1, 1] as [number, number, number, number])
    this.particles.push({
      x: o.x,
      y: o.y,
      z: o.z,
      vx: o.vx ?? 0,
      vy: o.vy ?? 0,
      vz: o.vz ?? 0,
      t: 0,
      life: o.life ?? 1,
      s0: o.s0 ?? 0.5,
      s1: o.s1 ?? o.s0 ?? 0.5,
      rot: o.rot ?? random(0, Math.PI * 2, true),
      rv: o.rv ?? random(-0.5, 0.5, true),
      c0,
      c1:
        o.c1 ?? ([c0[0], c0[1], c0[2], 0] as [number, number, number, number]),
      type: o.type ?? 0,
      drag: o.drag ?? 1,
      grav: o.grav ?? 0,
      seed: Math.random(),
      fin: o.fin ?? 0.08,
    })
  }

  /** `dt` in seconds. */
  update(dt: number) {
    this.time += dt
    this.mat.uniforms.uTime.value = this.time

    const list = this.particles
    let write = 0
    const pa = this.aPos.array as Float32Array
    const sa = this.aSize.array as Float32Array
    const ra = this.aRot.array as Float32Array
    const ca = this.aCol.array as Float32Array
    const ma = this.aMisc.array as Float32Array

    for (let i = 0; i < list.length; i += 1) {
      const p = list[i]
      p.t += dt
      if (p.t >= p.life) continue

      const damp = Math.max(0, 1 - p.drag * dt)
      p.vx *= damp
      p.vy *= damp
      p.vz *= damp
      p.vy += p.grav * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      p.rot += p.rv * dt

      const a = p.t / p.life
      const ease = 1 - (1 - a) * (1 - a)
      // Fade in briefly so puffs don't pop in hard.
      const fadeIn = Math.min(1, p.t / (p.life * p.fin + 1e-4))

      list[write] = p
      pa[write * 3] = p.x
      pa[write * 3 + 1] = p.y
      pa[write * 3 + 2] = p.z
      sa[write] = p.s0 + (p.s1 - p.s0) * ease
      ra[write] = p.rot
      for (let j = 0; j < 4; j += 1) {
        ca[write * 4 + j] = p.c0[j] + (p.c1[j] - p.c0[j]) * a
      }
      ca[write * 4 + 3] *= fadeIn
      ma[write * 4] = p.type
      ma[write * 4 + 1] = a
      ma[write * 4 + 2] = p.seed
      ma[write * 4 + 3] = 0
      write += 1
    }
    list.length = write
    this.geo.instanceCount = write
    this.aPos.needsUpdate = true
    this.aSize.needsUpdate = true
    this.aRot.needsUpdate = true
    this.aCol.needsUpdate = true
    this.aMisc.needsUpdate = true
  }

  clear() {
    this.particles.length = 0
    this.geo.instanceCount = 0
  }

  dispose() {
    this.clear()
    this.geo.dispose()
    this.mat.dispose()
  }
}

interface MetalPiece {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  ax: number
  ay: number
  az: number
  sc: number
  sx: number
  sy: number
  sz: number
  life: number
  age: number
  rest: boolean
  r: number
  g: number
  b: number
}

/** Small glowing box sparks (original mesh-style embers). */
interface EmberPiece {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  sc: number
  life: number
  age: number
  bounce: boolean
}

interface LightSlot {
  light: THREE.PointLight
  age: number
  duration: number
  peak: number
  active: boolean
}

/**
 * Tank / bullet blast FX — soft billboard smoke/fire, glowing box embers,
 * flash light, bouncing metal scraps.
 */
export class ExplosionSystem {
  private readonly alpha: SoftParticles
  private readonly add: SoftParticles
  private readonly metalPieces: MetalPiece[] = []
  private readonly emberPieces: EmberPiece[] = []
  private readonly metalMaps = createSteelMaps(64)
  private readonly metalMesh: THREE.InstancedMesh
  private readonly emberMesh: THREE.InstancedMesh
  private readonly lights: LightSlot[] = []
  private lightIndex = 0
  private groundY = 0

  private readonly matrix = new THREE.Matrix4()
  private readonly position = new THREE.Vector3()
  private readonly scaleVec = new THREE.Vector3()
  private readonly quaternion = new THREE.Quaternion()
  private readonly euler = new THREE.Euler()
  private readonly color = new THREE.Color()
  private readonly lookTarget = new THREE.Vector3()
  private readonly up = new THREE.Vector3(0, 1, 0)

  constructor(private readonly scene: THREE.Scene) {
    this.alpha = new SoftParticles(MAX_ALPHA, false)
    this.add = new SoftParticles(MAX_ADD, true)
    this.scene.add(this.alpha.mesh, this.add.mesh)

    const geo = new THREE.BoxGeometry(1, 0.35, 1)
    geo.setAttribute('uv2', geo.attributes.uv.clone())
    const material = createSteelMaterial(this.metalMaps)
    this.metalMesh = new THREE.InstancedMesh(geo, material, MAX_METAL)
    this.metalMesh.castShadow = true
    this.metalMesh.receiveShadow = true
    this.metalMesh.frustumCulled = false
    this.metalMesh.count = 0
    this.metalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.scene.add(this.metalMesh)

    const emberMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffaa44,
      emissiveIntensity: 3.2,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 1,
      depthWrite: false,
    })
    this.emberMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.35, 0.35, 2.0),
      emberMat,
      MAX_EMBERS,
    )
    this.emberMesh.frustumCulled = false
    this.emberMesh.count = 0
    this.emberMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.emberMesh.renderOrder = 6
    this.scene.add(this.emberMesh)

    for (let i = 0; i < LIGHT_POOL; i += 1) {
      const light = new THREE.PointLight(0xff8a40, 0, 10, 1.7)
      light.castShadow = false
      this.scene.add(light)
      this.lights.push({
        light,
        age: 0,
        duration: 1,
        peak: 0,
        active: false,
      })
    }
  }

  setGroundY(y: number) {
    this.groundY = y
  }

  /**
   * World-space blast at (wx, wz). `scale` < 1 = bullet pop; ≥ 1 = tank/eagle.
   * `height` is lift above the deck for the core flash.
   */
  spawn(wx: number, wz: number, color = 0xffb347, scale = 1, height = 0.35) {
    const big = scale >= 1
    const y = this.groundY + height
    const tint = new THREE.Color(color)

    // Core glow flash.
    this.add.spawn({
      x: wx,
      y: y + 0.08,
      z: wz,
      type: 3,
      s0: 0.55 * scale,
      s1: 1.1 * scale,
      life: 0.14,
      c0: [2.4, 1.4, 0.55, 1],
      c1: [1.2, 0.4, 0.1, 0],
    })

    const fireCount = big ? 10 : 5
    for (let i = 0; i < fireCount; i += 1) {
      const angle = (i / fireCount) * Math.PI * 2 + random(0, 0.5, true)
      const speed = random(0.5, 1.3, true) * scale
      this.add.spawn({
        x: wx + Math.cos(angle) * 0.04,
        y: y + random(0, 0.1, true),
        z: wz + Math.sin(angle) * 0.04,
        vx: Math.cos(angle) * speed,
        vy: random(1.0, 2.4, true) * scale,
        vz: Math.sin(angle) * speed,
        type: 1,
        s0: random(0.22, 0.38, true) * scale,
        s1: random(0.45, 0.85, true) * scale,
        life: random(0.35, 0.65, true),
        drag: 3.2,
        grav: 0.8,
        c0: [2.0 * tint.r, 0.9 * tint.g + 0.4, 0.2, 0.95],
        c1: [0.55, 0.12, 0.02, 0],
      })
    }

    // Original-style glowing box embers (more plentiful on tank kills).
    this.spawnEmbers(wx, y, wz, scale, big)

    const smokeCount = big ? 10 : 4
    for (let i = 0; i < smokeCount; i += 1) {
      const angle = (i / smokeCount) * Math.PI * 2 + random(0, 0.4, true)
      const speed = random(0.2, 0.7, true) * scale
      this.alpha.spawn({
        x: wx + Math.cos(angle) * 0.05,
        y: this.groundY + height * 0.6 + random(0, 0.2, true),
        z: wz + Math.sin(angle) * 0.05,
        vx: Math.cos(angle) * speed,
        vy: random(0.45, 1.1, true) * scale,
        vz: Math.sin(angle) * speed,
        type: 0,
        s0: (big ? random(0.35, 0.55, true) : random(0.18, 0.3, true)) * scale,
        s1: (big ? random(1.1, 1.8, true) : random(0.55, 0.95, true)) * scale,
        life: big ? random(2.2, 3.2, true) : random(0.8, 1.3, true),
        drag: 1.5,
        grav: 0.25,
        fin: 0.12,
        c0: big ? [0.08, 0.075, 0.07, 0.78] : [0.35, 0.33, 0.3, 0.5],
        c1: big ? [0.2, 0.19, 0.18, 0] : [0.4, 0.38, 0.36, 0],
      })
    }

    if (big) {
      this.spawnLight(wx, this.groundY + 0.75, wz, 0xff8a40, 14 * scale, 0.4)
      this.spawnMetal(wx, wz, scale)
    } else {
      this.spawnLight(wx, this.groundY + 0.5, wz, color, 6 * scale, 0.12)
    }
  }

  private spawnLight(
    x: number,
    y: number,
    z: number,
    col: number,
    peak: number,
    duration: number,
  ) {
    const slot = this.lights[this.lightIndex % this.lights.length]
    this.lightIndex += 1
    slot.light.position.set(x, y, z)
    slot.light.color.set(col)
    slot.light.distance = 4 + peak * 0.12
    slot.light.intensity = peak
    slot.age = 0
    slot.duration = duration
    slot.peak = peak
    slot.active = true
  }

  private spawnEmbers(
    wx: number,
    y: number,
    wz: number,
    scale: number,
    big: boolean,
  ) {
    const count = big ? Math.round(22 * scale) : Math.round(8 * scale)
    for (let i = 0; i < count; i += 1) {
      if (this.emberPieces.length >= MAX_EMBERS) this.emberPieces.shift()
      const angle = random(0, Math.PI * 2, true)
      const speed = random(1.4, 3.4, true) * scale
      this.emberPieces.push({
        x: wx + random(-0.04, 0.04, true),
        y: y + random(0, 0.08, true),
        z: wz + random(-0.04, 0.04, true),
        vx: Math.cos(angle) * speed,
        vy: random(1.6, 4.0, true) * scale,
        vz: Math.sin(angle) * speed,
        sc: random(0.028, 0.055, true) * scale,
        life: random(0.45, 0.85, true),
        age: 0,
        bounce: true,
      })
    }
  }

  private spawnMetal(wx: number, wz: number, scale: number) {
    const count = Math.round(5 * scale)
    for (let i = 0; i < count; i += 1) {
      if (this.metalPieces.length >= MAX_METAL) this.metalPieces.shift()
      const angle = random(0, Math.PI * 2, true)
      const speed = random(1.0, 2.4, true) * scale
      const sc = random(0.035, 0.07, true) * Math.min(scale, 1.3)
      const shade = random(0.35, 0.75, true)
      this.metalPieces.push({
        x: wx + random(-0.08, 0.08, true),
        y: this.groundY + random(0.15, 0.4, true),
        z: wz + random(-0.08, 0.08, true),
        vx: Math.cos(angle) * speed,
        vy: random(1.8, 3.8, true) * scale,
        vz: Math.sin(angle) * speed,
        rx: random(0, Math.PI * 2, true),
        ry: random(0, Math.PI * 2, true),
        rz: random(0, Math.PI * 2, true),
        ax: random(-12, 12, true),
        ay: random(-12, 12, true),
        az: random(-12, 12, true),
        sc,
        sx: random(1.0, 1.4, true),
        sy: random(0.4, 0.65, true),
        sz: random(0.7, 1.1, true),
        life: random(2.2, 3.6, true),
        age: 0,
        rest: false,
        r: shade,
        g: shade * 0.98,
        b: shade * 0.94,
      })
    }
  }

  /** `dt` in milliseconds. */
  update(dt: number) {
    const dtSec = dt / 1000
    this.alpha.update(dtSec)
    this.add.update(dtSec)
    this.updateEmbers(dtSec)
    this.updateMetal(dtSec)
    this.updateLights(dtSec)
  }

  private updateEmbers(dtSec: number) {
    const floorY = this.groundY + 0.03
    let write = 0
    for (let i = 0; i < this.emberPieces.length; i += 1) {
      const e = this.emberPieces[i]
      e.age += dtSec
      if (e.age >= e.life) continue

      e.vy += EMBER_GRAVITY * dtSec
      e.x += e.vx * dtSec
      e.y += e.vy * dtSec
      e.z += e.vz * dtSec
      if (e.bounce && e.y < floorY) {
        e.y = floorY
        if (Math.abs(e.vy) < 1.4) {
          e.bounce = false
          e.vx = 0
          e.vz = 0
          e.vy = 0
        } else {
          e.vy = -e.vy * 0.35
          e.vx *= 0.55
          e.vz *= 0.55
        }
      }

      const fade = clamp(e.age / e.life, 0, 1)
      const sc = e.sc * (1 - fade * 0.45)
      this.position.set(e.x, e.y, e.z)
      this.scaleVec.set(sc, sc, sc)
      if (e.vx * e.vx + e.vy * e.vy + e.vz * e.vz > 0.01) {
        this.lookTarget.set(e.x + e.vx, e.y + e.vy, e.z + e.vz)
        this.matrix.lookAt(this.position, this.lookTarget, this.up)
        this.quaternion.setFromRotationMatrix(this.matrix)
      } else {
        this.quaternion.identity()
      }
      this.matrix.compose(this.position, this.quaternion, this.scaleVec)
      this.emberMesh.setMatrixAt(write, this.matrix)
      this.color.setRGB(1, 0.85 * (1 - fade * 0.3), 0.45 * (1 - fade * 0.5))
      this.emberMesh.setColorAt(write, this.color)
      this.emberPieces[write] = e
      write += 1
    }
    this.emberPieces.length = write
    this.emberMesh.count = write
    this.emberMesh.instanceMatrix.needsUpdate = true
    if (this.emberMesh.instanceColor)
      this.emberMesh.instanceColor.needsUpdate = true
  }

  private updateMetal(dtSec: number) {
    const floorY = this.groundY + 0.025
    let write = 0
    for (let i = 0; i < this.metalPieces.length; i += 1) {
      const d = this.metalPieces[i]
      d.age += dtSec
      if (d.age >= d.life) continue

      if (!d.rest) {
        d.vy += METAL_GRAVITY * dtSec
        d.x += d.vx * dtSec
        d.y += d.vy * dtSec
        d.z += d.vz * dtSec
        d.rx += d.ax * dtSec
        d.ry += d.ay * dtSec
        d.rz += d.az * dtSec
        if (d.y < floorY) {
          d.y = floorY
          if (Math.abs(d.vy) < 1.3) {
            d.rest = true
            d.vx = 0
            d.vz = 0
            d.ax *= 0.15
            d.ay *= 0.15
            d.az *= 0.15
          } else {
            d.vy = -d.vy * 0.3
            d.vx *= 0.5
            d.vz *= 0.5
            d.ax *= 0.45
            d.az *= 0.45
          }
        }
      }

      const fade = Math.min(1, (d.life - d.age) / METAL_FADE)
      const sink = (1 - fade) * d.sc * 0.5
      this.euler.set(d.rx, d.ry, d.rz)
      this.quaternion.setFromEuler(this.euler)
      this.position.set(d.x, d.y - sink, d.z)
      this.scaleVec.set(
        d.sc * d.sx * fade,
        d.sc * d.sy * fade,
        d.sc * d.sz * fade,
      )
      this.matrix.compose(this.position, this.quaternion, this.scaleVec)
      this.metalMesh.setMatrixAt(write, this.matrix)
      this.color.setRGB(d.r, d.g, d.b)
      this.metalMesh.setColorAt(write, this.color)
      this.metalPieces[write] = d
      write += 1
    }
    this.metalPieces.length = write
    this.metalMesh.count = write
    this.metalMesh.instanceMatrix.needsUpdate = true
    if (this.metalMesh.instanceColor)
      this.metalMesh.instanceColor.needsUpdate = true
  }

  private updateLights(dtSec: number) {
    for (const slot of this.lights) {
      if (!slot.active) {
        slot.light.intensity = 0
        continue
      }
      slot.age += dtSec
      const a = slot.age / slot.duration
      if (a >= 1) {
        slot.active = false
        slot.light.intensity = 0
        continue
      }
      slot.light.intensity = slot.peak * Math.pow(1 - Math.min(1, a), 2)
    }
  }

  clear() {
    this.alpha.clear()
    this.add.clear()
    this.metalPieces.length = 0
    this.metalMesh.count = 0
    this.metalMesh.instanceMatrix.needsUpdate = true
    this.emberPieces.length = 0
    this.emberMesh.count = 0
    this.emberMesh.instanceMatrix.needsUpdate = true
    for (const slot of this.lights) {
      slot.active = false
      slot.light.intensity = 0
    }
  }

  dispose() {
    this.clear()
    this.scene.remove(
      this.alpha.mesh,
      this.add.mesh,
      this.metalMesh,
      this.emberMesh,
    )
    this.alpha.dispose()
    this.add.dispose()
    this.metalMesh.geometry.dispose()
    ;(this.metalMesh.material as THREE.Material).dispose()
    this.emberMesh.geometry.dispose()
    ;(this.emberMesh.material as THREE.Material).dispose()
    this.metalMaps.map.dispose()
    this.metalMaps.roughnessMap.dispose()
    this.metalMaps.metalnessMap.dispose()
    this.metalMaps.normalMap.dispose()
    for (const slot of this.lights) {
      this.scene.remove(slot.light)
    }
  }
}
