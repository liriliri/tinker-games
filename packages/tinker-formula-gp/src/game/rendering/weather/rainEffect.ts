import { createTyreSprayMaterial } from 'tinker-share/shaders/weather/tyreSpray.tsl'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import type { FormulaRenderer } from '../renderer'
import * as THREE from 'three'
import { clamp } from 'tinker-share/lib/math'
import { makeRng } from 'tinker-share/lib/textures/noise'
import type { OpponentCar } from '../../car/opponents'
import type { WeatherEffect, WeatherEffectContext } from '.'
import { RainLights } from './rainLights'
import { BodySplashes } from './bodySplashes'

const RAIN_COUNT = 1880
const RAIN_REDUCED_COUNT = 706
const RAIN_SPAN_XZ = 30
const RAIN_SPAN_Y = 17
const RAIN_WIND_X = -2.3
const RAIN_WIND_Z = -0.8

const SPRAY_MAX = 4096
const SPRAY_FLOATS = 15

interface RainUniforms {
  uWetness: { value: number }
  uRainTime: { value: number }
}

interface SavedSurfaceMat {
  mat: THREE.MeshStandardMaterial | MeshStandardNodeMaterial
  roughness: number
  envMapIntensity: number
  color: THREE.Color
  normalScale: THREE.Vector2
  rainUniforms: RainUniforms
}

const _camDelta = new THREE.Vector3()
const _camVel = new THREE.Vector3()
const _prevCamPos = new THREE.Vector3()
const _forward = new THREE.Vector3()
const _right = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _spawnPos = new THREE.Vector3()

/** 256x256 seamless soft-mist noise texture for tyre spray plumes. */
function createSprayNoiseTexture(): THREE.DataTexture {
  const size = 256
  const data = new Uint8Array(size * size * 4)
  const rng = makeRng(4192)
  const grid = Float32Array.from({ length: size * size }, () => rng())

  const sample = (x: number, y: number, freq: number): number => {
    const sx = (x * freq) / size
    const sy = (y * freq) / size
    const ix = sx | 0
    const iy = sy | 0
    const fx = sx - ix
    const fy = sy - iy
    const ux = fx * fx * (3 - 2 * fx)
    const uy = fy * fy * (3 - 2 * fy)
    const ix1 = (ix + 1) % freq
    const iy1 = (iy + 1) % freq
    const r0 = iy * size
    const r1 = iy1 * size
    const a = grid[r0 + ix] * (1 - ux) + grid[r0 + ix1] * ux
    const b = grid[r1 + ix] * (1 - ux) + grid[r1 + ix1] * ux
    return a * (1 - uy) + b * uy
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const low =
        sample(x, y, 8) * 0.34 +
        sample(x, y, 16) * 0.26 +
        sample(x, y, 32) * 0.2 +
        sample(x, y, 64) * 0.14 +
        sample(x, y, 128) * 0.06
      const fine =
        sample(x, y, 32) * 0.35 +
        sample(x, y, 64) * 0.35 +
        sample(x, y, 128) * 0.3
      const v0 = clamp((low - 0.5) * 2.2 + 0.5, 0, 1)
      const v1 = clamp((fine - 0.5) * 2.3 + 0.5, 0, 1)
      data[i] = Math.round(v0 * 255)
      data[i + 1] = Math.round(v1 * 255)
      data[i + 2] = Math.round(Math.pow(rng(), 6) * 255)
      data[i + 3] = 255
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

function wrapCoord(v: number, span: number): number {
  const r = v % span
  return r < 0 ? r + span : r
}

/** Single-draw-call LineSegments falling rain aligned with apexline-racing. */
function buildRainStreaks() {
  const rng = makeRng(95801)
  const drops: [number, number, number, number, number][] = []
  const positions = new Float32Array(RAIN_COUNT * 6)
  const colors = new Float32Array(RAIN_COUNT * 6)

  for (let i = 0; i < RAIN_COUNT; i++) {
    const x = rng() * RAIN_SPAN_XZ
    const y = rng() * RAIN_SPAN_Y
    const z = rng() * RAIN_SPAN_XZ
    const speed = 9.5 + rng() * 3.7
    const streak = (0.075 + rng() * 0.245) / speed
    drops.push([x, y, z, speed, streak])
    const s = 0.5 + rng() * 0.45
    const o = i * 6
    colors[o] = s * 0.76
    colors[o + 1] = s * 0.88
    colors[o + 2] = s
    colors[o + 3] = s * 0.46
    colors[o + 4] = s * 0.6
    colors[o + 5] = s * 0.68
  }

  const geo = new THREE.BufferGeometry()
  const posAttr = new THREE.BufferAttribute(positions, 3)
  posAttr.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('position', posAttr)
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const mat = new THREE.LineBasicMaterial({
    color: 0xe2e5e4,
    vertexColors: true,
    transparent: true,
    opacity: 0.185,
    depthWrite: false,
    toneMapped: false,
  })

  const mesh = new THREE.LineSegments(geo, mat)
  mesh.name = 'WeatherRainStreaks'
  mesh.frustumCulled = false
  mesh.renderOrder = 50
  mesh.userData.excludeFromGBuffer = true
  return { mesh, geo, mat, drops, positions, posAttr }
}

/** Instanced rolling water-spray plumes emitted behind moving cars. */
function buildSprayPlumes() {
  const baseGeo = new THREE.PlaneGeometry(2, 2)
  const geo = new THREE.InstancedBufferGeometry()
  geo.index = baseGeo.index
  geo.setAttribute('position', baseGeo.attributes.position)
  baseGeo.dispose()

  const buf = new Float32Array(SPRAY_MAX * SPRAY_FLOATS)
  const attr = new THREE.InstancedInterleavedBuffer(buf, SPRAY_FLOATS)
  attr.setUsage(THREE.DynamicDrawUsage)
  // Layout: aOrigin(x,y,z,birthTime), aDrift(vx,vy,vz,life), aShape(rx,ry,alpha,seed)
  geo.setAttribute('aOrigin', new THREE.InterleavedBufferAttribute(attr, 4, 0))
  geo.setAttribute('aDrift', new THREE.InterleavedBufferAttribute(attr, 4, 4))
  geo.setAttribute('aShape', new THREE.InterleavedBufferAttribute(attr, 4, 8))
  geo.setAttribute(
    'aContact',
    new THREE.InterleavedBufferAttribute(attr, 3, 12),
  )
  geo.instanceCount = 0

  const tex = createSprayNoiseTexture()
  const uniforms = {
    uTime: { value: 0 },
    uFilm: { value: tex },
  }

  const mat = createTyreSprayMaterial(uniforms)

  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'WeatherTyreSpray'
  mesh.frustumCulled = false
  mesh.renderOrder = 19
  mesh.userData.excludeFromGBuffer = true

  return { mesh, geo, mat, buf, attr, tex, uniforms }
}

export class RainEffect implements WeatherEffect {
  private lights?: RainLights
  private readonly bodySplashes
  private readonly streaks
  private readonly spray
  private readonly group = new THREE.Group()
  private readonly rng = makeRng(51973)
  private readonly savedMats: SavedSurfaceMat[] = []
  private surfacePatched = false
  private camInitialized = false
  private time = 0
  private sprayCursor = 0
  private sprayCount = 0
  private emitAcc = 0

  constructor(private readonly ctx: WeatherEffectContext) {
    this.bodySplashes = new BodySplashes()
    this.streaks = buildRainStreaks()
    this.spray = buildSprayPlumes()
    this.group.name = 'WeatherRainEffect'
    this.group.add(this.spray.mesh, this.streaks.mesh)
    ctx.scene.add(this.group)
    this.patchWetSurface()
  }

  private patchWetSurface(): void {
    if (this.surfacePatched) return
    const circuit = this.ctx.getCircuit?.()
    if (!circuit?.group) return
    this.surfacePatched = true
    const seen = new Set<THREE.Material>()
    circuit.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (!(
          m instanceof THREE.MeshStandardMaterial ||
          m instanceof MeshStandardNodeMaterial
        ))
          continue
        // Shared uniforms are the road material's contract for wetness and planar reflections.
        const rainUniforms = m.userData.rainUniforms as RainUniforms | undefined
        if (!rainUniforms) continue
        if (seen.has(m)) continue
        seen.add(m)
        this.savedMats.push({
          mat: m,
          roughness: m.roughness,
          envMapIntensity: m.envMapIntensity,
          color: m.color.clone(),
          normalScale: m.normalScale.clone(),
          rainUniforms,
        })
        rainUniforms.uWetness.value = 1.0
        rainUniforms.uRainTime.value = this.time
        m.envMapIntensity = 0.92
        m.needsUpdate = true
      }
    })
  }

  private emitCarSpray(
    car: OpponentCar,
    distSq: number,
    reduced: boolean,
  ): void {
    const speed = car.vehicle.speed
    if (speed < 6 || distSq > 195 * 195) return

    const speedFactor = Math.min(1, (speed - 6) / 68)
    const pos = car.model.group.position
    const quat = car.model.group.quaternion
    _forward.set(0, 0, -1).applyQuaternion(quat)
    _right.set(1, 0, 0).applyQuaternion(quat)

    const road = car.vehicle.circuit
    if (!road || Math.abs(car.vehicle.trackLateral) > road.halfWidth + 1) return
    const rearS = road.wrapS(car.vehicle.trackS - car.vehicle.cfg.rearAxle)
    const spawn = (
      side: number,
      back: number,
      lift: number,
      rx: number,
      ry: number,
      alpha: number,
      life: number,
      vxSide: number,
      vy: number,
      jet = false,
    ) => {
      const idx = this.sprayCursor
      this.sprayCursor = (this.sprayCursor + 1) % SPRAY_MAX
      if (this.sprayCount < SPRAY_MAX) this.sprayCount++
      const o = idx * SPRAY_FLOATS
      const b = this.spray.buf
      _spawnPos
        .copy(pos)
        .addScaledVector(_forward, -back)
        .addScaledVector(_right, side)
      b[o] = _spawnPos.x
      b[o + 1] = _spawnPos.y + lift
      b[o + 2] = _spawnPos.z
      b[o + 3] = this.time

      const carry =
        speed * (jet ? 0.56 + this.rng() * 0.28 : 0.24 + this.rng() * 0.14)
      b[o + 4] = _forward.x * carry + _right.x * vxSide
      b[o + 5] = vy + _forward.y * carry
      b[o + 6] = _forward.z * carry + _right.z * vxSide
      b[o + 7] = life

      b[o + 8] = rx
      b[o + 9] = ry
      b[o + 10] = alpha
      b[o + 11] = this.rng()
      // Sample the road at emission, so the plume retains its original density.
      b[o + 12] = car.vehicle.trackLateral + side
      b[o + 13] = rearS
      b[o + 14] = jet ? 1 : 0
    }

    const intensity = Math.sqrt(speedFactor) * (0.55 + 0.45 * speedFactor)
    // Left and right rear tyre plumes
    for (const sideSign of [-1, 1]) {
      spawn(
        sideSign * (0.86 + (this.rng() - 0.5) * 0.18),
        2.15 + this.rng() * 0.25,
        0.16 + this.rng() * 0.12,
        0.34 + 0.46 * speedFactor + 0.1 * this.rng(),
        0.32 + 0.22 * speedFactor + 0.08 * this.rng(),
        (0.18 + 0.12 * this.rng()) * intensity,
        0.85 + 0.65 * speedFactor + 0.25 * this.rng(),
        sideSign * (0.7 + this.rng() * 1.4),
        (1.6 + 2.4 * this.rng()) * (0.45 + 0.75 * speedFactor),
      )
      if (distSq < 48 * 48 && speedFactor > 0.08) {
        const count = reduced ? 1 : distSq < 24 * 24 ? 4 : 2
        for (let j = 0; j < count; j++) {
          const radius = 0.012 + this.rng() * 0.022
          const rise = (1.1 + this.rng() * 2.2) * (0.65 + speedFactor * 0.6)
          spawn(
            sideSign * (0.82 + this.rng() * 0.2),
            2.16,
            0.065,
            radius,
            radius,
            0.72 * intensity,
            rise / 5.8,
            sideSign * (1.2 + this.rng() * 4.6),
            rise,
            true,
          )
        }
      }
    }

    // Central diffuser rooster tail at higher speed
    if (speedFactor > 0.28) {
      spawn(
        (this.rng() - 0.5) * 0.5,
        2.45,
        0.24 + this.rng() * 0.14,
        0.48 + 0.45 * speedFactor,
        0.72 + 0.38 * speedFactor,
        0.16 * intensity,
        1.05 + 0.65 * speedFactor,
        (this.rng() - 0.5) * 1.2,
        2.8 + 2.2 * speedFactor,
      )
    }
  }

  update(dt: number, ctx: WeatherEffectContext): void {
    const safeDt = clamp(dt, 0.001, 0.1)
    this.time += safeDt
    this.patchWetSurface()
    for (const { rainUniforms } of this.savedMats) {
      rainUniforms.uRainTime.value = this.time
    }

    const cam = ctx.camera
    if (!this.camInitialized) {
      _prevCamPos.copy(cam.position)
      this.camInitialized = true
    }
    _camDelta.subVectors(cam.position, _prevCamPos)
    _prevCamPos.copy(cam.position)
    if (_camDelta.lengthSq() > 400) {
      _camVel.set(0, 0, 0)
    } else {
      _camVel.copy(_camDelta).divideScalar(safeDt)
    }

    const reduced = ctx.reducedRainEffects?.() === true
    const count = reduced ? RAIN_REDUCED_COUNT : RAIN_COUNT
    const { geo, drops, positions, posAttr } = this.streaks
    geo.setDrawRange(0, count * 2)

    const camPos = cam.position
    const vx = RAIN_WIND_X - _camVel.x / (1 + Math.abs(_camVel.x) / 50)
    const vyBase = -_camVel.y / (1 + Math.abs(_camVel.y) / 50)
    const vz = RAIN_WIND_Z - _camVel.z / (1 + Math.abs(_camVel.z) / 50)
    const driftX = this.time * -RAIN_WIND_X - camPos.x
    const driftZ = this.time * -RAIN_WIND_Z - camPos.z

    for (let i = 0; i < count; i++) {
      const [bx, by, bz, speed, streak] = drops[i]
      const u = wrapCoord(bx + driftX, RAIN_SPAN_XZ) - RAIN_SPAN_XZ * 0.5
      const d = wrapCoord(by - this.time * speed - camPos.y, RAIN_SPAN_Y) - 7
      const w = wrapCoord(bz + driftZ, RAIN_SPAN_XZ) - RAIN_SPAN_XZ * 0.5
      const px = camPos.x + u
      const py = camPos.y + d
      const pz = camPos.z + w
      const fade = streak * Math.min(1, (u * u + d * d + w * w) / 9)
      const o = i * 6
      positions[o] = px
      positions[o + 1] = py
      positions[o + 2] = pz
      positions[o + 3] = px + vx * fade
      positions[o + 4] = py + (speed + vyBase) * fade
      positions[o + 5] = pz + vz * fade
    }
    if (count > 0) {
      posAttr.clearUpdateRanges()
      posAttr.addUpdateRange(0, count * 6)
      posAttr.needsUpdate = true
    }

    this.spray.uniforms.uTime.value = this.time
    const cars = ctx.getCars?.()
    if (cars?.length) {
      const player = cars[0]
      this.bodySplashes.update(
        player.model.group,
        this.time,
        player.vehicle.speed,
        Math.max(1, window.innerHeight),
      )
      this.emitAcc += safeDt
      if (this.emitAcc >= 1 / 30) {
        this.emitAcc %= 1 / 30
        const startCursor = this.sprayCursor
        let written = 0
        for (let i = 0; i < cars.length; i++) {
          const car = cars[i]
          const distSq = car.model.group.position.distanceToSquared(
            cam.position,
          )
          if (reduced && distSq > 60 * 60) continue
          const before = this.sprayCursor
          this.emitCarSpray(car, distSq, reduced)
          written += (this.sprayCursor - before + SPRAY_MAX) % SPRAY_MAX
        }
        this.spray.geo.instanceCount = this.sprayCount
        if (written > 0) {
          const attr = this.spray.attr
          attr.clearUpdateRanges()
          if (written >= SPRAY_MAX) {
            attr.addUpdateRange(0, SPRAY_MAX * SPRAY_FLOATS)
          } else {
            const first = Math.min(written, SPRAY_MAX - startCursor)
            attr.addUpdateRange(
              startCursor * SPRAY_FLOATS,
              first * SPRAY_FLOATS,
            )
            if (written > first) {
              attr.addUpdateRange(0, (written - first) * SPRAY_FLOATS)
            }
          }
          attr.needsUpdate = true
        }
      }
    }
    // Keep up vector referenced cleanly for future wind/bank calculations.
    void _up
  }

  beforeRender(
    _renderer: FormulaRenderer,
    _dt: number,
    ctx: WeatherEffectContext,
  ): void {
    const cars = ctx.getCars?.() ?? []
    if (cars.length && (!this.lights || this.lights.capacity < cars.length)) {
      this.lights?.dispose()
      this.lights = new RainLights(cars.length)
      this.group.add(this.lights.mesh)
    }
    this.lights?.update(cars)
    this.patchWetSurface()
  }

  dispose(): void {
    this.lights?.dispose()
    this.bodySplashes.dispose()
    this.group.removeFromParent()
    this.streaks.geo.dispose()
    this.streaks.mat.dispose()
    this.spray.geo.dispose()
    this.spray.mat.dispose()
    this.spray.tex.dispose()

    for (const saved of this.savedMats) {
      saved.rainUniforms.uWetness.value = 0
      saved.mat.roughness = saved.roughness
      saved.mat.envMapIntensity = saved.envMapIntensity
      saved.mat.color.copy(saved.color)
      saved.mat.normalScale.copy(saved.normalScale)
      saved.mat.needsUpdate = true
    }
    this.savedMats.length = 0
  }
}
