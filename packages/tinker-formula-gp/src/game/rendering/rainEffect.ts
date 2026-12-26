import * as THREE from 'three'
import { makeRng } from 'tinker-share/lib/textures/noise'
import type { OpponentCar } from '../car/opponents'
import type { WeatherEffect, WeatherEffectContext } from './weather'
import { RainLights } from './rainLights'
import { BodySplashes } from './bodySplashes'

const RAIN_NEAR_COUNT = 2400
const RAIN_FAR_COUNT = 16800
const RAIN_TOTAL = RAIN_NEAR_COUNT + RAIN_FAR_COUNT

const SPRAY_MAX = 1600
const SPRAY_FLOATS = 12

interface RainUniforms {
  uWetness: { value: number }
  uRainTime: { value: number }
  uReflStrength: { value: number }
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
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform vec3 uCentre;
      uniform vec3 uDrift;
      uniform vec3 uWind;
      uniform vec3 uEyeSpeed;
      uniform vec2 uPixel;
      uniform float uGroundY;
      uniform float uDensity;
      varying vec4 vTaper;

      void main() {
        bool nearLayer = gl_InstanceID < ${RAIN_NEAR_COUNT};
        vec3 span = nearLayer ? vec3(4.3, 3.67, 4.55) : vec3(28.0, 22.0, 28.0);
        vec3 mid = nearLayer ? mix(cameraPosition, uCentre, 0.19) : uCentre;
        float mass = aSeed.w * aSeed.w;
        float terminal = 5.65 + 3.86 * aSeed.w;
        vec3 carry = vec3(uDrift.x, uDrift.y * terminal, uDrift.z);
        vec3 local = fract(aSeed.xyz + (carry - mid) / span + 0.5) - 0.5;
        vec3 world = mid + span * local;
        vec3 eye = (viewMatrix * vec4(world, 1.0)).xyz;
        float depth = -eye.z;
        float dist = length(eye);
        float farFade = 1.0 - smoothstep(0.407, 0.5, max(max(abs(local.x), abs(local.z)), abs(local.y)));
        float heightAboveGround = world.y - uGroundY;

        float speed = length(uEyeSpeed);
        float rush = clamp(speed / 65.0, 0.0, 1.0);
        float nearZ = mix(0.26, 1.66 + aSeed.z * 0.65, rush);
        if (depth < 0.12 || heightAboveGround < -0.1 || dist < nearZ || dist > 26.0 || farFade < 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vTaper = vec4(0.0);
          return;
        }

        vec3 fall = mat3(viewMatrix) * vec3(uWind.x, -terminal, uWind.z);
        vec3 sweep = mat3(viewMatrix) * uEyeSpeed;
        float farFocus = smoothstep(2.2, 8.8, depth);
        float shutter = mix(0.006 + 0.0105 * mass, (0.0055 + 0.0108 * mass) * (0.76 + 0.38 * farFocus), rush);
        float sweepLimit = terminal * mix(1.08, 0.5, farFocus);
        float tracking = sweepLimit * inversesqrt(sweepLimit * sweepLimit + dot(sweep, sweep));
        vec3 travel = (fall - sweep * mix(1.0, tracking, smoothstep(0.0, 0.24, rush))) * shutter;

        // Energy-conserving angular shutter limit (matches f1-rain-race car-material.js).
        vec2 arc = (travel.xy + eye.xy * (travel.z / depth)) / depth;
        float arcLimit = 0.010 + 0.014 * mass + 0.004 * (1.0 - smoothstep(2.6, 7.8, depth));
        float response = inversesqrt(1.0 + dot(arc, arc) / (arcLimit * arcLimit));
        travel *= response;

        vec4 a = projectionMatrix * vec4(eye - 0.5 * travel, 1.0);
        vec4 b = projectionMatrix * vec4(eye + 0.5 * travel, 1.0);
        vec2 dir = (b.xy / max(0.12, b.w) - a.xy / max(0.12, a.w)) * uPixel;
        vec2 edge = vec2(-dir.y, dir.x) * inversesqrt(0.0001 + dot(dir, dir));

        // Optical sub-pixel footprint with energy conservation so drops stay delicate and filmic.
        float focal = projectionMatrix[1][1] * uPixel.y * 0.5;
        float radius = clamp(focal * (0.00028 + 0.00053 * mass) / max(0.9, depth), 0.11, 2.0);
        float halfW = max(1.05, 0.88 + radius);
        vec4 clip = mix(a, b, 0.5 + position.y);
        clip.xy += (position.x * 2.0) * 2.0 * halfW * edge * clip.w / uPixel;

        float shine = fract(aSeed.z * 507.37);
        float scatter = (0.46 + 0.54 * mass) * (0.39 + 0.61 * shine);
        float volume = (1.0 - smoothstep(12.0, 26.0, dist)) * smoothstep(nearZ, nearZ + 1.4, dist);
        float groundFade = smoothstep(-0.1, 0.18, heightAboveGround);
        float energy = (nearLayer ? 0.85 : 1.0) * uDensity * scatter * volume * (0.32 + radius) / halfW;
        energy *= mix(1.0, (0.79 + 0.21 * response) * (1.04 + 0.43 * farFocus), rush);
        vTaper = vec4(position.xy * 2.0, energy * groundFade * farFade, shine);
        gl_Position = vTaper.z < 0.0006 ? vec4(2.0, 2.0, 2.0, 1.0) : clip;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vTaper;

      void main() {
        float side = 1.0 - smoothstep(0.025, 1.0, abs(vTaper.x));
        float lengthwise = (1.0 - smoothstep(0.54, 1.0, abs(vTaper.y))) * (0.78 + 0.19 * vTaper.y);
        float alpha = min(0.48, 1.85 * vTaper.z * side * lengthwise);
        if (alpha < 0.002) discard;
        vec3 hue = mix(vec3(0.47, 0.55, 0.65), vec3(0.86, 0.90, 0.92), vTaper.w);
        gl_FragColor = vec4(hue, alpha);
      }
    `,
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
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec4 aOrigin;
      attribute vec4 aDrift;
      attribute vec4 aShape;
      varying vec2 vLocalUV;
      varying vec2 vNoiseUV;
      varying vec3 vCloud;

      void main() {
        float elapsed = uTime - aOrigin.w;
        if (elapsed < 0.0 || elapsed >= aDrift.w || aShape.z < 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vCloud = vec3(0.0);
          return;
        }
        float a = clamp(elapsed / max(aDrift.w, 0.001), 0.0, 1.0);
        float seed = aShape.w;
        float advect = elapsed / (1.0 + elapsed * 2.4);
        vec3 center = aOrigin.xyz + aDrift.xyz * advect;
        center.y -= elapsed * elapsed * 0.55;
        float spread = elapsed * (1.25 + 0.9 * advect);
        vec2 radii = aShape.xy + vec2(spread, spread * 0.62);

        vec4 mv = modelViewMatrix * vec4(center, 1.0);
        float z = -mv.z;
        if (z < 0.25) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vCloud = vec3(0.0);
          return;
        }

        float nearFade = smoothstep(0.6, 2.2 + radii.x * 0.5, z);
        float farFade = 1.0 - smoothstep(75.0, 185.0, z);
        float alpha = aShape.z * nearFade * farFade * pow(max(0.0, 1.0 - a), 1.55) / (1.0 + spread * 0.85);
        if (alpha < 0.002) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vCloud = vec3(0.0);
          return;
        }

        vec2 p = position.xy;
        mv.xy += p * radii;
        gl_Position = projectionMatrix * mv;

        float rot = seed * 28.0 + a * (mod(seed * 100.0, 2.0) > 1.0 ? 1.4 : -1.4);
        float c = cos(rot);
        float s = sin(rot);
        vec2 w = mat2(c, s, -s, c) * p;
        vLocalUV = p;
        vNoiseUV = w * 0.34 + vec2(seed * 17.0, seed * 7.0) + vec2(0.04, 0.08) * a;
        vCloud = vec3(alpha, seed, a);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uFilm;
      varying vec2 vLocalUV;
      varying vec2 vNoiseUV;
      varying vec3 vCloud;

      void main() {
        float radial = max(0.0, 1.0 - dot(vLocalUV, vLocalUV));
        if (radial <= 0.0 || vCloud.x < 0.002) discard;
        vec3 n = texture2D(uFilm, vNoiseUV).rgb;
        float lobe = texture2D(uFilm, vNoiseUV * 1.65 + vec2(0.22, 0.51)).r;
        float density = 0.25 + 0.95 * n.r + 0.22 * n.g + 0.32 * lobe;
        float weight = min(0.32, vCloud.x * radial * radial * density * 0.72);
        if (weight < 0.003) discard;
        vec3 base = vec3(0.14, 0.17, 0.20) * (0.76 + 0.24 * n.r + 0.11 * vLocalUV.y + 0.095 * lobe);
        gl_FragColor = vec4(base, weight);
      }
    `,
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
    const size = renderer.getSize(_rtSize)
    const rtW = Math.min(640, Math.max(256, Math.round(size.x * 0.5)))
    const rtH = Math.min(360, Math.max(144, Math.round(size.y * 0.5)))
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

    // Mirror the camera across the horizontal road plane at the player car's height.
    const carY = ctx.getCars?.()[0]?.vehicle.position.y ?? 0
    const planeY = carY
    if (cam.position.y <= planeY + 0.05) {
      for (const { rainUniforms } of this.savedMats) {
        if (rainUniforms) rainUniforms.uReflStrength.value = 0
      }
      return
    }

    const rCam = this.reflCamera
    rCam.fov = cam.fov
    rCam.aspect = cam.aspect
    rCam.near = cam.near
    rCam.far = cam.far
    rCam.updateProjectionMatrix()

    rCam.position.set(
      cam.position.x,
      2 * planeY - cam.position.y,
      cam.position.z,
    )
    cam.getWorldDirection(_forward)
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
      renderer.clear()
      renderer.render(ctx.scene, rCam)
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
