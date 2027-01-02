import { float, min, mix, positionWorld, texture, uniform, vec2 } from 'three/tsl'
import {
  PMREMGenerator,
  ShadowNode,
  type Node,
  type NodeBuilder,
  type NodeFrame,
} from 'three/webgpu'
import type { FormulaRenderer } from './renderer'
/** Key light, dynamic car + static track shadows, IBL and exposure. */

import * as THREE from 'three'
import type { Sky } from 'tinker-share/lib/rendering/atmosphericSky'
import isNil from 'licia/isNil'
import { luma } from '../../lib/util'
import { WIDE_CAR_SHADOW_LAYER } from './lod/carLod'
import { StaticTrackShadows } from './staticShadows'

const CAR_SHADOW_HALF = 30
const NEAR_CAR_SHADOW_HALF = 7
const NEAR_CAR_SHADOW_SIZE = 2048
const CAR_SHADOW_DEPTH = 90
const _camDir = new THREE.Vector3()
const _colour = new THREE.Color()
const _envC = new THREE.Color()
const _envSky = new THREE.Color()
const _rayPerp = new THREE.Vector3()
const _rayOrigin = new THREE.Vector3()
const _rayDir = new THREE.Vector3()
const _camFwd = new THREE.Vector3()
const _shadowRight = new THREE.Vector3()
const _shadowUp = new THREE.Vector3()
const _shadowPos = new THREE.Vector3()

const WORLD_UP = new THREE.Vector3(0, 1, 0)

/** 4300 K metal-halide, the colour every night circuit is lit with. */
const FLOODLIGHT_COLOUR = new THREE.Color(1.0, 0.93, 0.8)

const NEUTRAL_KEY = new THREE.Color(1, 1, 1)

/** White-balance the amber low-angle sun transmittance toward neutral; night floodlights stay warm. */
const KEY_WHITE_BALANCE = 0.58

// Hemispherical IBL albedo: half tarmac (0.07), half grass/gravel (0.16), area-weighted mean ~0.11.
const ENV_GROUND_ALBEDO = new THREE.Color(0.112, 0.116, 0.098)

// The 0-8 deg band stands for vertical barriers and grandstands: ~half sky at grazing incidence, but 3-4x the ground's albedo.
const ENV_BAND_ALBEDO = new THREE.Color(0.2, 0.192, 0.176)
const ENV_BAND_ELEVATION = 8 // degrees
const ENV_GROUND_RADIUS = 900 // metres; inside the PMREM camera's 2000 m far plane

const ENV_BAND_SEGMENTS = 48

// Vertical surfaces see a bit over half sky (the rest is bounce), so this converts hemispherical sky irradiance to the band's.
const ENV_BAND_SKY_VIEW = 0.55

/** The floor's radiance already includes `environmentIntensity` and PMREM applies it again, so the sky term is divided back out once. The gain exceeds 1 because the 900 m sphere stands in for a much closer, brighter world than a 0.11-albedo plane at infinity. */
const ENV_BOUNCE_GAIN = 3.5

// Eclipse-probe occluders: opaque architecture only, since alpha-tested fences, hoardings and trees let rays through holes. Terrain and SpectatorEstate are too costly (brute-force probing: 40 ms to 2.1 s).
const KEY_RESCUE_ROOTS = ['Grandstands', 'PitLane', 'Towers']

const KEY_RESCUE_MIN_ELEVATION = 8

const KEY_RESCUE_MIN_DISTANCE = 6

const KEY_RESCUE_RANGE = 400

// The gap between KEY_RESCUE_TRIGGER and KEY_RESCUE_ACCEPT is deliberate hysteresis around the eclipse decision.
const KEY_RESCUE_TRIGGER = 0.99
const KEY_RESCUE_ACCEPT = 0.2

interface LightingOptions {
  carShadowSize?: number
  envRefreshInterval?: number
  environmentIntensity?: number
  bounceGain?: number
  keyRescue?: boolean
  exposureBias?: number
  adaptation?: number
  referenceEV?: number
  sunBoost?: number
  shadowIntensity?: number
  fillBoost?: number
  exposureScale?: number
  aerialBrightness?: number
}

interface KeyProbeHit {
  lat: number
  hgt: number
  root: string | null
  obj?: string
  d?: number
}

interface KeyRescueLog {
  authored: { el: number; az: number }
  authoredBlocked: number
  focus: number[]
  chosen: { el: number; az: number } | null
  chosenBlocked: number | null
  hits: KeyProbeHit[] | null
}

// Exact sampling offsets from references/spa/src/wgsl/light/sun.wgsl.
const SPREAD8 = [
  [0.25, 0.0],
  [-0.319267, 0.292486],
  [0.048872, -0.556874],
  [0.402452, 0.524912],
  [-0.738535, -0.130634],
  [0.699605, -0.445022],
  [-0.234003, 0.870485],
  [-0.446259, -0.859279],
] as const

// 8-tap rotated-disk PCF using spa's SPREAD8 pattern. Uses hardware `.compare()`
// exclusively so WebGPU never mixes raw depth loads with comparison samplers.
function filterCarShadow({
  depthTexture,
  shadowCoord,
  shadow,
}: {
  depthTexture: THREE.DepthTexture
  shadowCoord: Node<'vec3'>
  shadow: THREE.DirectionalLightShadow
}): Node<'float'> {
  const radius = 1.25 / shadow.mapSize.x
  let lit: Node<'float'> = float(0)
  for (const [ox, oy] of SPREAD8) {
    const sampleUv = shadowCoord.xy.add(vec2(ox * radius, oy * radius))
    lit = lit.add(
      texture(depthTexture, sampleUv).compare(
        shadowCoord.z,
      ) as unknown as Node<'float'>,
    )
  }
  return lit.mul(1 / 8)
}

class DynamicCarShadows extends ShadowNode {
  readonly carLight: THREE.DirectionalLight
  private frameIndex = 0
  private halfExtent: number

  constructor(
    private readonly key: THREE.DirectionalLight,
    private readonly focus: THREE.Vector3,
    mapSize: number,
    halfExtent: number,
    normalBias: number,
    private readonly updateInterval = 1,
  ) {
    const light = new THREE.DirectionalLight()
    light.name = 'Cars'
    light.shadow.mapSize.setScalar(mapSize)
    light.shadow.bias = -0.0002
    light.shadow.normalBias = normalBias
    Object.assign(light.shadow, { filterNode: filterCarShadow })
    const cam = light.shadow.camera
    cam.left = -halfExtent
    cam.right = halfExtent
    cam.top = halfExtent
    cam.bottom = -halfExtent
    const depth = halfExtent <= 10 ? CAR_SHADOW_DEPTH * 0.5 : CAR_SHADOW_DEPTH
    cam.near = 1
    cam.far = depth * 2
    cam.updateProjectionMatrix()
    super(light, light.shadow)
    this.carLight = light
    this.halfExtent = halfExtent
  }

  setFrustum(halfExtent: number, normalBias: number, bias: number): void {
    if (
      this.halfExtent === halfExtent &&
      this.carLight.shadow.normalBias === normalBias &&
      this.carLight.shadow.bias === bias
    )
      return
    this.halfExtent = halfExtent
    this.carLight.shadow.normalBias = normalBias
    this.carLight.shadow.bias = bias
    const cam = this.carLight.shadow.camera
    cam.left = -halfExtent
    cam.right = halfExtent
    cam.top = halfExtent
    cam.bottom = -halfExtent
    const depth = halfExtent <= 10 ? CAR_SHADOW_DEPTH * 0.5 : CAR_SHADOW_DEPTH
    cam.near = 1
    cam.far = depth * 2
    cam.updateProjectionMatrix()
    this.carLight.shadow.needsUpdate = true
  }

  override updateBefore(frame: NodeFrame): boolean | undefined {
    const light = this.carLight
    const shadow = light.shadow
    shadow.intensity = this.key.shadow.intensity
    if (!shadow.autoUpdate && !shadow.needsUpdate) return undefined
    if (this.updateInterval > 1) {
      const shouldUpdate =
        shadow.needsUpdate || this.frameIndex % this.updateInterval === 0
      this.frameIndex = shouldUpdate ? 1 : this.frameIndex + 1
      if (!shouldUpdate) return undefined
    }

    _rayDir.subVectors(this.key.position, this.key.target.position).normalize()
    // Snap shadow camera target to texel grid to prevent shimmering.
    _shadowRight.crossVectors(WORLD_UP, _rayDir)
    if (_shadowRight.lengthSq() < 1e-6) _shadowRight.set(1, 0, 0)
    else _shadowRight.normalize()
    _shadowUp.crossVectors(_rayDir, _shadowRight).normalize()

    const texel = (this.halfExtent * 2) / shadow.mapSize.x
    const tx = Math.round(this.focus.dot(_shadowRight) / texel) * texel
    const ty = Math.round(this.focus.dot(_shadowUp) / texel) * texel
    // Quantize depth along the light ray so curved bodywork/halo in cockpit view don't shimmer.
    const tz = Math.round(this.focus.dot(_rayDir) / 0.5) * 0.5
    _shadowPos
      .set(0, 0, 0)
      .addScaledVector(_shadowRight, tx)
      .addScaledVector(_shadowUp, ty)
      .addScaledVector(_rayDir, tz)

    light.target.position.copy(_shadowPos)
    const depth = this.halfExtent <= 10 ? CAR_SHADOW_DEPTH * 0.5 : CAR_SHADOW_DEPTH
    light.position.copy(_shadowPos).addScaledVector(_rayDir, depth)
    light.updateMatrixWorld(true)
    light.target.updateMatrixWorld(true)
    shadow.updateMatrices(light)
    return super.updateBefore(frame)
  }
}

class CarShadowCascades extends DynamicCarShadows {
  staticShadows?: StaticTrackShadows
  readonly near: DynamicCarShadows
  private readonly center
  private readonly blendStart = uniform(4.5)
  private readonly blendEnd = uniform(6.5)

  constructor(key: THREE.DirectionalLight, focus: THREE.Vector3, size: number) {
    // Wide distant-car silhouettes only need updating every other frame.
    super(key, focus, size, CAR_SHADOW_HALF, 0.036, 2)
    this.near = new DynamicCarShadows(
      key,
      focus,
      NEAR_CAR_SHADOW_SIZE,
      NEAR_CAR_SHADOW_HALF,
      0.022,
    )
    this.near.carLight.name = 'Cars near player'
    this.center = uniform(focus)
  }

  setCockpitMode(enabled: boolean): void {
    if (enabled) {
      // Tighten to 6.4m x 6.4m around the car (~3.1mm/texel at 2048) for crisp halo/cockpit/nose shadows.
      this.near.setFrustum(3.2, 0.008, -0.00012)
      this.blendStart.value = 2.3
      this.blendEnd.value = 3.0
    } else {
      this.near.setFrustum(NEAR_CAR_SHADOW_HALF, 0.022, -0.0002)
      this.blendStart.value = 4.5
      this.blendEnd.value = 6.5
    }
  }

  override setup(builder: NodeBuilder) {
    const wide = super.setup(builder)
    if (!wide) return wide

    // Blend inside the near map so its orthographic border never shows.
    const distance = positionWorld.distance(this.center)
    const fade = distance.smoothstep(this.blendStart, this.blendEnd)
    const cars = mix(
      this.near as unknown as Node<'vec4'>,
      wide as Node<'vec4'>,
      fade,
    )
    return this.staticShadows
      ? min(cars, this.staticShadows as unknown as Node<'float'>)
      : cars
  }

  override dispose(): void {
    this.near.dispose()
    super.dispose()
  }
}

export class Lighting {
  renderer: FormulaRenderer
  scene: THREE.Scene
  sky: Sky

  sun: THREE.DirectionalLight
  fill: THREE.HemisphereLight
  floodlights: THREE.DirectionalLight[]
  floodBoost: number
  /** 0-1: trackside floodlight towers switched on (rain gloom). */
  floodlightLevel = 0
  private _towerSpots: THREE.Vector3[] = []
  private _towerLights: THREE.PointLight[] = []
  private _towerMats: {
    panel: THREE.MeshStandardMaterial
    halo: THREE.MeshBasicMaterial
    panelBase: number
    haloBase: number
    haloColour: THREE.Color
  } | null = null
  pmrem: PMREMGenerator
  envScene: THREE.Scene
  envRT: THREE.RenderTarget | null
  envGround!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  envBand!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  _focus: THREE.Vector3
  _camera: THREE.PerspectiveCamera | null
  _envDirty: boolean
  _envAge: number
  envRefreshInterval: number
  baseEnvironmentIntensity: number
  environmentIntensity: number
  bounceGain: number
  keyRescue: boolean
  _rescueCache: Map<string, { el: number; az: number }>
  _rescueRoots: THREE.Object3D[] | null
  _raycaster: THREE.Raycaster | null
  keyRescueLog: KeyRescueLog | null
  exposureBias: number
  adaptation: number
  referenceEV: number
  exposureRange: [number, number]
  sunBoost: number
  shadowIntensity: number
  fillBoost: number
  exposureScale: number
  aerialBrightness: number
  keyDirection: THREE.Vector3
  _skyBase: number
  _lastApplied: number
  keyIntensity?: number
  keyRescueDebug?: boolean
  keyProbeHits?: KeyProbeHit[]
  _shadowSideAge?: number
  _shadowSideSeen?: WeakSet<THREE.Material>
  // Keep tower PointLights disabled to match apexline-racing (emissive panels/halos still glow in rain).
  private towerLightLimit = 0
  ev100?: number
  private readonly nodeCascades: CarShadowCascades
  keyAmbientRatio?: number

  constructor(
    renderer: FormulaRenderer,
    scene: THREE.Scene,
    sky: Sky,
    opts: LightingOptions = {},
  ) {
    this.renderer = renderer
    this.scene = scene
    this.sky = sky

    this.sun = new THREE.DirectionalLight(0xffffff, 3.4)
    this.sun.name = 'Sun'
    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(opts.carShadowSize ?? 1536)
    this.sun.shadow.camera.near = 1
    this.sun.shadow.radius = 1.05
    scene.add(this.sun, this.sun.target)

    this.fill = new THREE.HemisphereLight(0x9fc0ff, 0x2a2622, 0.35)
    scene.add(this.fill)

    // Two cross-lit night floodlight banks.
    this.floodlights = []
    for (let i = 0; i < 2; i++) {
      const l = new THREE.DirectionalLight(0xfff2df, 0)
      l.name = `Floodlight${i}`
      l.castShadow = false
      const az = i === 0 ? 2.2 : -1.1
      l.position.set(Math.sin(az) * 120, 190, Math.cos(az) * 120)
      scene.add(l, l.target)
      this.floodlights.push(l)
    }
    this.floodBoost = 0

    this.pmrem = new PMREMGenerator(renderer)

    // Dedicated scene keeps other objects out of the IBL; the mesh shares the sky's uniforms but compiles with far fewer steps.
    this.envScene = new THREE.Scene()
    this.envScene.add(sky.envMesh)

    this.envRT = null
    this._focus = new THREE.Vector3()
    this._camera = null
    this._envDirty = true
    this._envAge = 1e9
    this.envRefreshInterval = opts.envRefreshInterval ?? 3.0
    // Sky's share of illuminance, tuned with `sunBoost`. `baseEnvironmentIntensity` is this file's calibration and nothing outside may write it; `environmentIntensity` is the live value.
    this.baseEnvironmentIntensity = opts.environmentIntensity ?? 1.7
    this.environmentIntensity = this.baseEnvironmentIntensity

    this.bounceGain = opts.bounceGain ?? ENV_BOUNCE_GAIN

    /** Set false to take the shot author's compass bearing literally. */
    this.keyRescue = opts.keyRescue !== false
    /** authored `elevation|azimuth` -> the bearing actually used. */
    this._rescueCache = new Map<string, { el: number; az: number }>()
    this._rescueRoots = null
    this._raycaster = null
    /** Last decision, for tools/_l5key.mjs. */
    this.keyRescueLog = null

    // Calibration: `exposureBias` makes metered EV land on the tone map and is only meaningful against measured scene radiances.
    this.exposureBias = opts.exposureBias ?? 4.85
    this.adaptation = opts.adaptation ?? 0.72 // 1 = full auto-exposure, 0 = fixed
    this.referenceEV = opts.referenceEV ?? 1.35 // metered EV100 of a clear noon
    this.exposureRange = [0.35, 6.0]

    // -- SUN / SKY RATIO ----------------------------------------------------
    // Raises only the key so shadows read; the IBL already carries the sky's share in `_skyBase`, and this ratio is tuned as a pair with `environmentIntensity`.
    this.sunBoost = opts.sunBoost ?? 5.1
    this.shadowIntensity = opts.shadowIntensity ?? 1.0
    this.fillBoost = opts.fillBoost ?? 1.0
    this.exposureScale = opts.exposureScale ?? 1.0

    // -- aerial perspective -------------------------------------------------
    // 0.90 approximates the 30-40% haze of a real photograph at 2 km without erasing the sky's colour.
    this.aerialBrightness = opts.aerialBrightness ?? 1.0

    this.nodeCascades = new CarShadowCascades(
      this.sun,
      this._focus,
      opts.carShadowSize ?? 1536,
    )
    this.nodeCascades.carLight.shadow.camera.layers.set(WIDE_CAR_SHADOW_LAYER)
    Object.assign(this.sun.shadow, { shadowNode: this.nodeCascades })

    /** Direction the key light comes FROM: the sun by day, the main floodlight bank at night. */
    this.keyDirection = new THREE.Vector3().copy(sky.sunDirection)
    this._skyBase = this.sun.intensity
    this._lastApplied = this.sun.intensity

    // After `keyDirection` / `_skyBase` exist — the floor is tinted from them.
    this._buildEnvGround()
    this.syncToSky()
  }

  setCamera(camera: THREE.PerspectiveCamera): this {
    this._camera = camera
    return this
  }

  syncToSky(): this {
    const s = this.sky
    const i = s.sunIntensity()
    const night = s.uniforms.uNight.value

    s.sunColour(_colour)
    if (night > 0.01) {
      _colour.lerp(FLOODLIGHT_COLOUR, night)
    } else {
      // The balance tapers off towards the horizon, so a low sun keeps its
      // sunrise and sunset colour while a high sun reads as neutral daylight.
      const wb =
        KEY_WHITE_BALANCE * THREE.MathUtils.clamp((s.elevation - 8) / 18, 0, 1)
      _colour.lerp(NEUTRAL_KEY, wb)
    }

    // `_skyBase` is the sky's own illuminance share; the night floodlight bank is added on top.
    this._skyBase = 0.35 + 3.6 * i
    this.floodBoost = night * 3.1

    // At night a high, off-axis floodlight bank replaces the sun as key so cars still throw hard, short shadows.
    if (night > 0.5) {
      const az = THREE.MathUtils.degToRad(s.azimuth + 52)
      this.keyDirection
        .set(Math.sin(az) * 0.52, 0.85, Math.cos(az) * 0.52)
        .normalize()
    } else {
      this.keyDirection.copy(s.sunDirection)
    }

    this.sun.position.copy(this.keyDirection).multiplyScalar(100)
    this.nodeCascades.staticShadows?.invalidate()
    this.sun.color.copy(_colour)
    this.sun.shadow.intensity = this.shadowIntensity
    this._applyKeyIntensity()

    this.fill.color.copy(s.skyColour()).lerp(FLOODLIGHT_COLOUR, night * 0.8)
    this.fill.groundColor.setRGB(
      0.13 + 0.07 * i,
      0.13 + 0.07 * i,
      0.125 + 0.065 * i,
      THREE.LinearSRGBColorSpace,
    )
    // Balanced open-sky + ground bounce keeps shadow interiors off pure black without washing out sun-to-shadow contrast.
    this.fill.intensity = (0.075 + 0.065 * i) * this.fillBoost + night * 0.55

    for (const l of this.floodlights) {
      l.intensity = night * 1.35
      l.visible = l.intensity > 0
    }
    for (const l of this.floodlights) l.color.copy(FLOODLIGHT_COLOUR)

    this._envDirty = true
    this._updateExposure()
    return this
  }

  /** Applies `sunBoost` on output; `_skyBase` remains the literal sky share `0.35 + 3.6 * sunIntensity()`. */
  _applyKeyIntensity(): void {
    const key = this._skyBase * this.sunBoost + this.floodBoost
    this.sun.intensity = key
    this._lastApplied = key
    this.keyIntensity = key
  }

  /** Unit vector toward a sun at (elevation, azimuth) in degrees, matching `Sky.setSun`'s spherical convention. */
  _sunDirFrom(
    elevationDeg: number,
    azimuthDeg: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const e = THREE.MathUtils.degToRad(elevationDeg)
    const a = THREE.MathUtils.degToRad(azimuthDeg)
    return out.set(
      Math.cos(e) * Math.sin(a),
      Math.sin(e),
      Math.cos(e) * Math.cos(a),
    )
  }

  /** Fraction of the six-ray architecture probe blocked; returns -1 before the world exists, which must never be cached as a decision. Samples three lateral offsets at 0.45 m (floor/diffuser) and 1.05 m (roll hoop). */
  _probeKeyOcclusion(dir: THREE.Vector3): number {
    if (!this._rescueRoots || !this._rescueRoots.length) {
      this._rescueRoots = KEY_RESCUE_ROOTS.map((n) =>
        this.scene.getObjectByName(n),
      ).filter((r): r is THREE.Object3D => Boolean(r))
    }
    const roots = this._rescueRoots
    if (!roots.length) return -1
    if (!this._raycaster) this._raycaster = new THREE.Raycaster()
    const rc = this._raycaster
    rc.near = 0
    rc.far = KEY_RESCUE_RANGE

    _rayPerp.crossVectors(dir, WORLD_UP)
    if (_rayPerp.lengthSq() < 1e-8) _rayPerp.set(1, 0, 0)
    _rayPerp.normalize()

    const dbg: KeyProbeHit[] | null = this.keyRescueDebug ? [] : null
    let blocked = 0,
      total = 0
    for (const lat of [-2.2, 0, 2.2]) {
      for (const hgt of [0.45, 1.05]) {
        _rayOrigin.copy(this._focus).addScaledVector(_rayPerp, lat)
        _rayOrigin.y += hgt
        rc.set(_rayOrigin, dir)
        let hit = false
        for (const r of roots) {
          let list: THREE.Intersection[]
          // One geometry without a position attribute must not be able to take the frame down.
          try {
            list = rc.intersectObject(r, true)
          } catch {
            continue
          }
          for (const h of list) {
            if (h.distance > KEY_RESCUE_MIN_DISTANCE) {
              hit = true
              if (dbg)
                dbg.push({
                  lat,
                  hgt,
                  root: r.name,
                  obj: h.object.name || h.object.type,
                  d: +h.distance.toFixed(1),
                })
              break
            }
          }
          if (hit) break
        }
        if (hit) blocked++
        else if (dbg) dbg.push({ lat, hgt, root: null })
        total++
      }
    }
    if (dbg) this.keyProbeHits = dbg
    return blocked / total
  }

  /** Authored sun bearings can hide the key behind architecture, so rescue mirrors the bearing about the view axis, then lifts the sun, then falls back to the authored bearing. It moves the sky, not just the light, and caches against the authored (elevation, azimuth). */
  _rescueKey(): boolean {
    if (!this.keyRescue || !this._camera) return false
    const s = this.sky
    if (s.uniforms.uNight.value > 0.3) return false
    const el = s.elevation,
      az = s.azimuth
    if (!(el > KEY_RESCUE_MIN_ELEVATION)) return false

    // Clear the cache past 64 entries so a running time-of-day cycle cannot grow it every frame.
    if (this._rescueCache.size > 64) this._rescueCache.clear()

    const cacheKey = `${el.toFixed(2)}|${az.toFixed(2)}`
    const hit = this._rescueCache.get(cacheKey)
    if (hit) {
      if (Math.abs(hit.el - el) < 1e-6 && Math.abs(hit.az - az) < 1e-6)
        return false
      s.setSun(hit.el, hit.az)
      this.syncToSky()
      return true
    }

    const f0 = this._probeKeyOcclusion(this._sunDirFrom(el, az, _rayDir))
    this.keyRescueLog = {
      authored: { el: +el.toFixed(2), az: +az.toFixed(2) },
      authoredBlocked: f0,
      focus: this._focus.toArray().map((v) => +v.toFixed(1)),
      chosen: null,
      chosenBlocked: null,
      hits: this.keyProbeHits ?? null,
    }
    if (f0 < 0) return false
    if (f0 < KEY_RESCUE_TRIGGER) {
      this._rescueCache.set(cacheKey, { el, az })
      return false
    }

    this._camera.getWorldDirection(_camFwd)
    const camAz = THREE.MathUtils.radToDeg(Math.atan2(_camFwd.x, _camFwd.z))
    const mirrored = 2 * camAz - az

    const candidates = [
      { el, az: mirrored },
      { el: Math.min(el + 18, 78), az: mirrored },
      { el: Math.min(el + 18, 78), az },
      { el: Math.min(el + 32, 82), az },
    ]
    let chosen = null,
      chosenBlock = 1
    for (const c of candidates) {
      const f = this._probeKeyOcclusion(this._sunDirFrom(c.el, c.az, _rayDir))
      if (f >= 0 && f <= KEY_RESCUE_ACCEPT) {
        chosen = c
        chosenBlock = f
        break
      }
    }
    this.keyRescueLog.chosen = chosen
      ? { el: +chosen.el.toFixed(2), az: +chosen.az.toFixed(2) }
      : null
    this.keyRescueLog.chosenBlocked = chosen ? chosenBlock : null
    if (!chosen) {
      this._rescueCache.set(cacheKey, { el, az })
      return false
    }

    this._rescueCache.set(cacheKey, { el: chosen.el, az: chosen.az })
    s.setSun(chosen.el, chosen.az)
    this.syncToSky()
    return true
  }

  /** Metered exposure in scene-referred units, meaningful only against the calibration in `exposureBias`. */
  _updateExposure(): void {
    const s = this.sky
    const sunLum = luma(this.sun.color.r, this.sun.color.g, this.sun.color.b)
    const cosGround = Math.max(0, s.sunDirection.y)
    const cosKey = Math.max(0, this.keyDirection.y)
    const direct =
      this._skyBase * this.sunBoost * sunLum * cosGround +
      this.floodBoost * cosKey
    const ambient =
      (s.averageLuminance() * this.environmentIntensity + this.fill.intensity) *
      Math.PI
    // Reflected luminance off an 18% grey Lambertian ground.
    const sceneLuminance = (0.18 * (direct + ambient)) / Math.PI

    /** Scene-referred direct-to-ambient irradiance ratio on a horizontal surface, exactly what a cast shadow removes; do not tune it from framebuffer pixels because the ACES shoulder compresses sunlit road far more than shadow. */
    this.keyAmbientRatio = direct / Math.max(ambient, 1e-6)

    const ev100 = Math.log2((Math.max(sceneLuminance, 1e-5) * 100) / 12.5)
    const target =
      this.referenceEV + (ev100 - this.referenceEV) * this.adaptation
    this.ev100 = target

    const e =
      (this.exposureBias * this.exposureScale) / (1.2 * Math.pow(2, target))
    this.renderer.toneMappingExposure = THREE.MathUtils.clamp(
      e,
      this.exposureRange[0],
      this.exposureRange[1],
    )
  }

  /** `pmrem.fromScene` renders from the origin, so sky alone would light every face from below with no horizon reflection. An unlit hemispherical floor and low trackside band supply ground and architecture radiance, not albedo. */
  _buildEnvGround(): void {
    const R = ENV_GROUND_RADIUS
    const mk = (
      geo: THREE.BufferGeometry,
    ): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> => {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          side: THREE.BackSide,
          toneMapped: false,
          fog: false,
          depthWrite: true,
        }),
      )
      m.frustumCulled = false
      // `sky.envMesh` draws with `depthTest: false` at renderOrder 0, so the floor has to be queued AFTER it.
      m.renderOrder = 1
      return m
    }

    this.envGround = mk(
      new THREE.SphereGeometry(
        R,
        24,
        8,
        0,
        Math.PI * 2,
        Math.PI * 0.5,
        Math.PI * 0.5,
      ),
    )
    this.envGround.name = 'EnvGround'

    // Trackside band from 0 to ENV_BAND_ELEVATION degrees, vertex-coloured because the horizon is not one colour.
    const h = R * Math.tan(THREE.MathUtils.degToRad(ENV_BAND_ELEVATION))
    this.envBand = mk(
      new THREE.CylinderGeometry(R, R, h, ENV_BAND_SEGMENTS, 1, true),
    )
    this.envBand.position.y = h * 0.5
    this.envBand.name = 'EnvHorizonBand'
    this.envBand.material.vertexColors = true
    const bandPos = this.envBand.geometry.attributes.position
    this.envBand.geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(bandPos.count * 3), 3),
    )

    this.envScene.add(this.envGround, this.envBand)
    this._updateEnvGround()
  }

  /** Re-tint the IBL floor as a Lambertian patch (`albedo * E / PI`) from key, sky and fill irradiance, dividing out the extra `environmentIntensity` (see `ENV_BOUNCE_GAIN`). The horizon band is vertex-coloured because warm and cool trackside walls give reflections their ambient shape. */
  _updateEnvGround(): void {
    if (!this.envGround) return
    const s = this.sky
    // The IBL ground and horizon represent both sunlit and shaded surfaces.
    // Avoid reflecting full direct sun into every recess and roof underside.
    const sunlitFraction = THREE.MathUtils.lerp(
      0.68,
      1,
      s.uniforms.uNight.value,
    )
    const key = (this.keyIntensity ?? this._lastApplied) * sunlitFraction
    const cos = Math.max(0, this.keyDirection.y)
    const env = Math.max(this.environmentIntensity, 1e-3)
    const skyIrr = Math.PI * s.averageLuminance() * env + this.fill.intensity

    // Spectral irradiance: the key carries sun/floodlight colour, ambient the sky's; `inv` folds in Lambertian 1/PI, the extra `environmentIntensity` undo and the bounce gain.
    const k = this.sun.color,
      a = s.skyColour(_envSky)
    const inv = this.bounceGain / (Math.PI * env)
    _envC.setRGB(
      (k.r * key * cos + a.r * skyIrr) * inv,
      (k.g * key * cos + a.g * skyIrr) * inv,
      (k.b * key * cos + a.b * skyIrr) * inv,
      THREE.LinearSRGBColorSpace,
    )
    this.envGround.material.color.copy(_envC).multiply(ENV_GROUND_ALBEDO)

    // A vertical surface has no Y normal, so only the key's horizontal component lights the band.
    const kx = this.keyDirection.x,
      kz = this.keyDirection.z
    const kh = Math.hypot(kx, kz)
    const horiz = key * kh // key irradiance at grazing
    const skyVert = skyIrr * ENV_BAND_SKY_VIEW + skyIrr * 0.1 // sky + a little floor bounce
    const geo = this.envBand.geometry
    const pos = geo.attributes.position as THREE.BufferAttribute,
      col = geo.attributes.color as THREE.BufferAttribute
    const ux = kh > 1e-5 ? kx / kh : 0,
      uz = kh > 1e-5 ? kz / kh : 1
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i)
      const r = Math.hypot(x, z) || 1
      const nx = -x / r,
        nz = -z / r
      // Soft wrap avoids the visible seam a hard `max(0, .)` left where the band's lit and dark halves meet in reflections.
      const d = nx * ux + nz * uz
      const lit = Math.max(0, (d + 0.28) / 1.28)
      const e = horiz * lit
      col.setXYZ(
        i,
        (k.r * e + a.r * skyVert) * inv * ENV_BAND_ALBEDO.r,
        (k.g * e + a.g * skyVert) * inv * ENV_BAND_ALBEDO.g,
        (k.b * e + a.b * skyVert) * inv * ENV_BAND_ALBEDO.b,
      )
    }
    col.needsUpdate = true
    this.envBand.material.color.setRGB(1, 1, 1, THREE.LinearSRGBColorSpace)
  }

  refreshEnvironment(): THREE.Texture {
    const prev = this.envRT
    this._updateEnvGround()
    const prevDither = this.sky.uniforms.uDisableDither.value
    this.sky.uniforms.uDisableDither.value = 1
    try {
      this.envRT = this.pmrem.fromScene(this.envScene, 0.0, 0.5, 2000, {
        size: 128,
      })
      this.scene.environment = this.envRT.texture
      this.scene.environmentIntensity = this.environmentIntensity
      this.scene.background = null
    } finally {
      this.sky.uniforms.uDisableDither.value = prevDither
    }
    if (prev) prev.dispose()
    this._envDirty = false
    this._envAge = 0
    return this.envRT.texture
  }

  update(dt: number, focus?: THREE.Vector3): void {
    if (focus) this._focus.copy(focus)
    this._envAge += dt

    // Before anything reads `keyDirection`: the shot's authored bearing may put the sun behind a grandstand. Cached against the authored sun.
    this._rescueKey()

    this._applyKeyIntensity()
    this._updateTowerLights()

    this._applyShadowSide()
    this._fitCascades()

    if (this._envDirty) this.refreshEnvironment()
  }

  /** Tower lamp positions and the materials that glow with them. */
  setTowerLights(
    spots: THREE.Vector3[],
    mats?: { panel: THREE.MeshStandardMaterial; halo: THREE.MeshBasicMaterial },
  ): void {
    this._towerSpots = spots
    this._towerMats = mats
      ? {
          ...mats,
          panelBase: mats.panel.emissiveIntensity,
          haloBase: mats.halo.opacity,
          haloColour: mats.halo.color.clone(),
        }
      : null
  }

  // Keep nearby towers lit on both sides of the camera. Fade out a light
  // before its slot is reassigned to another tower.
  _updateTowerLights(): void {
    const level = this.floodlightLevel
    const m = this._towerMats
    if (m) {
      // HDR values: bloom turns the overshoot into a glow around the lamp bank.
      m.panel.emissiveIntensity = m.panelBase + 6 * level
      m.halo.opacity = Math.min(1, m.haloBase + 0.5 * level)
      m.halo.color.copy(m.haloColour).multiplyScalar(1 + 5 * level)
    }
    const on =
      this.towerLightLimit > 0 && level > 0.01 && this._towerSpots.length > 0
    if (on && !this._towerLights.length) {
      for (let i = 0; i < 4; i++) {
        const l = new THREE.PointLight(FLOODLIGHT_COLOUR, 0, 150, 2)
        l.name = `TowerLight${i}`
        l.castShadow = false
        this._towerLights.push(l)
      }
    }
    this._towerLights.forEach((light, i) => {
      const active = on && i < this.towerLightLimit
      if (active && !light.parent) this.scene.add(light)
      else if (!active && light.parent) this.scene.remove(light)
    })
    if (!on) return
    const spots = this._towerSpots
      .map((position) => ({
        position,
        distance: position.distanceTo(this._focus),
      }))
      .sort((a, b) => a.distance - b.distance)
    const nextDistance = spots[this.towerLightLimit]?.distance ?? Infinity
    this._towerLights.forEach((light, i) => {
      const spot = spots[i]
      if (!spot || i >= this.towerLightLimit) {
        light.intensity = 0
        return
      }
      light.position.copy(spot.position)
      const fade = THREE.MathUtils.smoothstep(
        nextDistance - spot.distance,
        0,
        45,
      )
      light.intensity = 2900 * level * fade
    })
  }

  /** Keep thin bodywork and tyres visible to the shadow pass from either side. */
  _applyShadowSide(): void {
    this._shadowSideAge = (this._shadowSideAge ?? 1e9) + 1
    if (this._shadowSideAge < 45) return
    this._shadowSideAge = 0
    if (!this._shadowSideSeen) this._shadowSideSeen = new WeakSet()
    const seen = this._shadowSideSeen
    this.scene.traverse((o) => {
      const obj = o as THREE.Object3D & {
        material?: THREE.Material | THREE.Material[] | null
      }
      if (!obj.castShadow || !obj.material) return
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (!m || seen.has(m)) continue
        seen.add(m)
        if (isNil(m.shadowSide)) m.shadowSide = THREE.DoubleSide
      }
    })
  }

  setCockpitShadows(enabled: boolean): void {
    this.nodeCascades.setCockpitMode(enabled)
  }

  setStaticShadowCasters(
    roots: readonly THREE.Object3D[],
    dryScenery: THREE.Object3D,
  ): void {
    if (this.sun.castShadow)
      this.nodeCascades.staticShadows = new StaticTrackShadows(
        this.sun,
        roots,
        dryScenery,
      )
  }

  _fitCascades(): void {
    this.nodeCascades.carLight.shadow.intensity = this.shadowIntensity
  }

  get shadowsReady(): boolean {
    return (
      !this.sun.castShadow ||
      (this.nodeCascades.carLight.shadow.map != null &&
        this.nodeCascades.near.carLight.shadow.map != null)
    )
  }

  reuseShadowsDuring<T>(render: () => T): T {
    const shadows = [
      this.nodeCascades.carLight.shadow,
      this.nodeCascades.near.carLight.shadow,
    ].map((shadow) => ({
      shadow,
      autoUpdate: shadow.autoUpdate,
      needsUpdate: shadow.needsUpdate,
    }))
    try {
      for (const { shadow } of shadows) {
        if (!shadow.map) continue
        shadow.autoUpdate = false
        shadow.needsUpdate = false
      }
      return render()
    } finally {
      for (const { shadow, autoUpdate, needsUpdate } of shadows) {
        shadow.autoUpdate = autoUpdate
        shadow.needsUpdate = needsUpdate
      }
    }
  }

  setReducedDetail(reduced: boolean): void {
    this.towerLightLimit = 0
  }

  setEnvironmentIntensity(v: number): void {
    this.environmentIntensity = v
    this.scene.environmentIntensity = v
  }

  setCarShadowsActive(active: boolean, forceUpdate = false): void {
    const wide = this.nodeCascades.carLight.shadow
    const near = this.nodeCascades.near.carLight.shadow
    wide.autoUpdate = active
    near.autoUpdate = active
    if (forceUpdate) {
      wide.needsUpdate = true
      near.needsUpdate = true
    }
  }

  dispose(): void {
    this.nodeCascades.staticShadows?.dispose()
    this.nodeCascades.dispose()
    if (this.envRT) this.envRT.dispose()
    for (const m of [this.envGround, this.envBand]) {
      if (!m) continue
      m.geometry.dispose()
      m.material.dispose()
    }
    for (const l of this._towerLights) l.removeFromParent()
    this.pmrem.dispose()
  }
}
