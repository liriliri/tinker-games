import * as THREE from 'three'
import { makeRng } from 'tinker-share/lib/textures/noise'
import type { OpponentCar } from '../../car/opponents'
import type { WeatherEffect, WeatherEffectContext } from '.'
import { RainLights } from './rainLights'
import { BodySplashes } from './bodySplashes'
import rainStreaksVert from '../shaders/rain/rainStreaks.vert?raw'
import rainStreaksFrag from '../shaders/rain/rainStreaks.frag?raw'
import tyreSprayVert from '../shaders/rain/tyreSpray.vert?raw'
import tyreSprayFrag from '../shaders/rain/tyreSpray.frag?raw'

const RAIN_NEAR_COUNT = 2400
const RAIN_FAR_COUNT = 16800
const RAIN_TOTAL = RAIN_NEAR_COUNT + RAIN_FAR_COUNT

const SPRAY_MAX = 1600
const SPRAY_FLOATS = 12

interface RainUniforms {
  uWetness: { value: number }
  uRainTime: { value: number }
  uReflStrength: { value: number }
  uReflFade: { value: THREE.Vector2 }
  uReflMatrix: { value: THREE.Matrix4 }
  uReflection: { value: THREE.Texture }
}

interface SavedSurfaceMat {
  mat: THREE.MeshStandardMaterial
  roughness: number
  envMapIntensity: number
  color: THREE.Color
  normalScale: THREE.Vector2
  rainUniforms?: RainUniforms
  prevReflection?: THREE.Texture
}

const _camDelta = new THREE.Vector3()
const _camVel = new THREE.Vector3()
const _prevCamPos = new THREE.Vector3()
const _forward = new THREE.Vector3()
const _right = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _spawnPos = new THREE.Vector3()
const _reflTarget = new THREE.Vector3()
const _reflMatrix = new THREE.Matrix4()
const _rtSize = new THREE.Vector2()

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
      const v0 = Math.max(0, Math.min(1, (low - 0.5) * 2.2 + 0.5))
      const v1 = Math.max(0, Math.min(1, (fine - 0.5) * 2.3 + 0.5))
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

/** Instanced falling rain streaks with camera-velocity parallax slant. */
function buildRainStreaks() {
  const baseGeo = new THREE.PlaneGeometry(1, 1)
  const geo = new THREE.InstancedBufferGeometry()
  geo.index = baseGeo.index
  geo.setAttribute('position', baseGeo.attributes.position)
  baseGeo.dispose()

  const rng = makeRng(21479)
  const seeds = new Float32Array(RAIN_TOTAL * 4)
  for (let i = 0; i < RAIN_TOTAL; i++) {
    seeds[i * 4] = rng()
    seeds[i * 4 + 1] = rng()
    seeds[i * 4 + 2] = rng()
    seeds[i * 4 + 3] = rng()
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4))
  geo.instanceCount = RAIN_TOTAL

  const uniforms = {
    uCentre: { value: new THREE.Vector3() },
    uDrift: { value: new THREE.Vector3() },
    uWind: { value: new THREE.Vector3(1.8, 0, -0.7) },
    uEyeSpeed: { value: new THREE.Vector3() },
    uPixel: { value: new THREE.Vector2(1280, 720) },
    uGroundY: { value: 0 },
    uDensity: { value: 1.5 },
  }

  const mat = new THREE.ShaderMaterial({
    name: 'WeatherRainStreaks',
    defines: { RAIN_NEAR_COUNT },
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: rainStreaksVert,
    fragmentShader: rainStreaksFrag,
  })

  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'WeatherRainStreaks'
  mesh.frustumCulled = false
  mesh.renderOrder = 50
  mesh.userData.excludeFromGBuffer = true
  return { mesh, geo, mat, uniforms }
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
  geo.instanceCount = 0

  const tex = createSprayNoiseTexture()
  const uniforms = {
    uTime: { value: 0 },
    uFilm: { value: tex },
  }

  const mat = new THREE.ShaderMaterial({
    name: 'WeatherTyreSpray',
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    vertexShader: tyreSprayVert,
    fragmentShader: tyreSprayFrag,
  })

  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'WeatherTyreSpray'
  mesh.frustumCulled = false
  mesh.renderOrder = 19
  mesh.userData.excludeFromGBuffer = true

  return { mesh, geo, mat, buf, attr, tex, uniforms }
}

export class RainEffect implements WeatherEffect {
  private lights?: RainLights
  private readonly bodySplashes = new BodySplashes()
  private readonly streaks = buildRainStreaks()
  private readonly spray = buildSprayPlumes()
  private readonly group = new THREE.Group()
  private readonly rng = makeRng(51973)
  private readonly savedMats: SavedSurfaceMat[] = []
  private readonly asphaltMeshes: THREE.Object3D[] = []
  private readonly reflCamera = new THREE.PerspectiveCamera()
  private reflTarget: THREE.WebGLRenderTarget | null = null
  private surfacePatched = false
  private camInitialized = false
  private time = 0
  private sprayCursor = 0
  private sprayCount = 0
  private emitAcc = 0

  constructor(private readonly ctx: WeatherEffectContext) {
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
        if (
          !(m instanceof THREE.MeshStandardMaterial) ||
          m.customProgramCacheKey?.() !== 'apex-track-asphalt'
        ) {
          continue
        }
        this.asphaltMeshes.push(obj)
        if (seen.has(m)) continue
        seen.add(m)
        const rainUniforms = m.userData.rainUniforms as RainUniforms | undefined
        const prevReflection = rainUniforms?.uReflection.value
        this.savedMats.push({
          mat: m,
          roughness: m.roughness,
          envMapIntensity: m.envMapIntensity,
          color: m.color.clone(),
          normalScale: m.normalScale.clone(),
          rainUniforms,
          prevReflection,
        })
        if (rainUniforms) {
          rainUniforms.uWetness.value = 1.0
          rainUniforms.uRainTime.value = this.time
          rainUniforms.uReflStrength.value = 1.0
          if (this.reflTarget) {
            rainUniforms.uReflection.value = this.reflTarget.texture
          }
        }
        m.envMapIntensity = 0.92
        m.needsUpdate = true
      }
    })
  }

  private emitCarSpray(car: OpponentCar, distSq: number): void {
    const speed = car.vehicle.speed
    if (speed < 6 || distSq > 195 * 195) return

    const speedFactor = Math.min(1, (speed - 6) / 68)
    const pos = car.model.group.position
    const quat = car.model.group.quaternion
    _forward.set(0, 0, -1).applyQuaternion(quat)
    _right.set(1, 0, 0).applyQuaternion(quat)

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

      const carry = speed * (0.24 + this.rng() * 0.14)
      b[o + 4] = _forward.x * carry + _right.x * vxSide
      b[o + 5] = vy
      b[o + 6] = _forward.z * carry + _right.z * vxSide
      b[o + 7] = life

      b[o + 8] = rx
      b[o + 9] = ry
      b[o + 10] = alpha
      b[o + 11] = this.rng()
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
    const safeDt = Math.min(Math.max(dt, 0.001), 0.1)
    this.time += safeDt
    this.patchWetSurface()
    for (const saved of this.savedMats) {
      if (saved.rainUniforms) {
        saved.rainUniforms.uRainTime.value = this.time
      }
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
    this.streaks.geo.instanceCount = reduced
      ? RAIN_NEAR_COUNT + RAIN_FAR_COUNT / 6
      : RAIN_TOTAL

    // Center the rain volume slightly ahead of the camera so streaks fill the forward view.
    cam.getWorldDirection(_forward)
    const su = this.streaks.uniforms
    su.uCentre.value.copy(cam.position).addScaledVector(_forward, 10)
    su.uDrift.value.set(
      this.time * su.uWind.value.x,
      -this.time,
      this.time * su.uWind.value.z,
    )
    su.uEyeSpeed.value.copy(_camVel)
    su.uGroundY.value = Math.min(cam.position.y - 1.2, (ctx.getCars?.()[0]?.vehicle.position.y ?? cam.position.y - 2))
    su.uPixel.value.set(
      Math.max(1, window.innerWidth),
      Math.max(1, window.innerHeight),
    )

    // Update tyre spray plumes.
    this.spray.uniforms.uTime.value = this.time
    const cars = ctx.getCars?.()
    if (cars?.length) {
      const player = cars[0]
      this.bodySplashes.update(
        player.model.group,
        this.time,
        player.vehicle.speed,
        su.uPixel.value.y,
      )
      this.emitAcc += safeDt
      if (this.emitAcc >= 1 / 30) {
        this.emitAcc = 0
        const startCursor = this.sprayCursor
        let written = 0
        for (let i = 0; i < cars.length; i++) {
          const car = cars[i]
          const distSq = car.model.group.position.distanceToSquared(cam.position)
          if (reduced && distSq > 60 * 60) continue
          const before = this.sprayCursor
          this.emitCarSpray(car, distSq)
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
            attr.addUpdateRange(startCursor * SPRAY_FLOATS, first * SPRAY_FLOATS)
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
    renderer: THREE.WebGLRenderer,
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
    if (!this.savedMats.length) return
    const cam = ctx.camera
    const planeY = cars[0]?.vehicle.position.y ?? 0
    if (cam.position.y <= planeY + 0.05 || !ctx.lighting.shadowsReady) {
      for (const { rainUniforms } of this.savedMats) {
        if (rainUniforms) rainUniforms.uReflStrength.value = 0
      }
      return
    }

    const reduced = ctx.reducedRainEffects?.() === true
    const size = renderer.getSize(_rtSize)
    const rtW = reduced
      ? Math.max(1, Math.min(384, Math.round(216 * cam.aspect)))
      : Math.min(640, Math.max(256, Math.round(size.x * 0.5)))
    const rtH = reduced
      ? Math.max(1, Math.min(216, Math.round(rtW / cam.aspect)))
      : Math.min(360, Math.max(144, Math.round(size.y * 0.5)))
    if (
      !this.reflTarget ||
      this.reflTarget.width !== rtW ||
      this.reflTarget.height !== rtH
    ) {
      this.reflTarget?.dispose()
      this.reflTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
        type: THREE.HalfFloatType,
        depthBuffer: true,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
      })
      for (const saved of this.savedMats) {
        if (saved.rainUniforms) {
          saved.rainUniforms.uReflection.value = this.reflTarget.texture
        }
      }
    }

    cam.getWorldDirection(_forward)

    const rCam = this.reflCamera
    // Match the main camera's lens, including zoom and projection offsets.
    rCam.near = cam.near
    rCam.far = cam.far
    rCam.projectionMatrix.copy(cam.projectionMatrix)
    rCam.projectionMatrixInverse.copy(cam.projectionMatrixInverse)

    rCam.position.set(
      cam.position.x,
      2 * planeY - cam.position.y,
      cam.position.z,
    )
    _reflTarget
      .copy(cam.position)
      .addScaledVector(_forward, 50)
    _reflTarget.y = 2 * planeY - _reflTarget.y
    rCam.up.set(0, 1, 0)
    rCam.lookAt(_reflTarget)
    rCam.updateMatrixWorld(true)

    _reflMatrix.multiplyMatrices(
      rCam.projectionMatrix,
      rCam.matrixWorldInverse,
    )
    for (const saved of this.savedMats) {
      if (saved.rainUniforms) {
        saved.rainUniforms.uReflMatrix.value.copy(_reflMatrix)
        saved.rainUniforms.uReflFade.value.set(reduced ? 34 : 90, reduced ? 80 : 240)
        saved.rainUniforms.uReflStrength.value = THREE.MathUtils.smoothstep(
          cam.position.y - planeY,
          0.05,
          0.3,
        )
      }
    }

    // Lamp effects are authored for direct viewing. Their HDR cards can
    // turn into large white patches when sampled through the wet-road mips.
    const hidden: THREE.Object3D[] = [this.group, ...this.asphaltMeshes]
    for (const name of ['Towers-floodlightPanel', 'Towers-floodlightHalo']) {
      const lamp = ctx.scene.getObjectByName(name)
      if (lamp) hidden.push(lamp)
    }
    const previousVisibility = hidden.map((object) => object.visible)
    const prevTarget = renderer.getRenderTarget()
    const prevShadows = renderer.shadowMap.autoUpdate
    try {
      for (const object of hidden) object.visible = false
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(this.reflTarget)
      if (!renderer.autoClear) renderer.clear()
      if (ctx.renderReflection) ctx.renderReflection(rCam)
      else renderer.render(ctx.scene, rCam)
    } finally {
      renderer.setRenderTarget(prevTarget)
      renderer.shadowMap.autoUpdate = prevShadows
      hidden.forEach((object, i) => {
        object.visible = previousVisibility[i]
      })
    }
  }

  dispose(): void {
    this.lights?.dispose()
    this.bodySplashes.dispose()
    this.reflTarget?.dispose()
    this.reflTarget = null
    this.group.removeFromParent()
    this.streaks.geo.dispose()
    this.streaks.mat.dispose()
    this.spray.geo.dispose()
    this.spray.mat.dispose()
    this.spray.tex.dispose()

    for (const saved of this.savedMats) {
      if (saved.rainUniforms) {
        saved.rainUniforms.uWetness.value = 0
        saved.rainUniforms.uReflStrength.value = 0
        if (saved.prevReflection) {
          saved.rainUniforms.uReflection.value = saved.prevReflection
        }
      }
      saved.mat.roughness = saved.roughness
      saved.mat.envMapIntensity = saved.envMapIntensity
      saved.mat.color.copy(saved.color)
      saved.mat.normalScale.copy(saved.normalScale)
      saved.mat.needsUpdate = true
    }
    this.savedMats.length = 0
    this.asphaltMeshes.length = 0
  }
}
