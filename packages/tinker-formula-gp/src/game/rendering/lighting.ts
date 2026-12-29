/** Key light, cascaded shadows, IBL and exposure. CSM patches three's lighting chunks globally, never per material; `environmentIntensity` is the live ratio over calibrated `baseEnvironmentIntensity`, and `sunBoost` sets the key's share. */

import * as THREE from 'three'
import {
  CSMShader,
  type CSMShader as CSMShaderChunks,
} from 'three/addons/csm/CSMShader.js'

import type { Sky } from 'tinker-share/shaders/environment/atmosphericSky'
import { aerialUniforms } from 'tinker-share/shaders/environment/aerialFog'

// @types/three declares CSMShader as an interface only, while the addon exports the runtime chunk object.
declare module 'three/addons/csm/CSMShader.js' {
  export const CSMShader: CSMShaderChunks
}

const CASCADES = 4

/** View depth in metres the cascade ladder spans; baked into the shader as `CSM_SHADOW_FAR`, so CPU splits MUST normalise by it. */
const CASCADE_FAR = 260

/** Hard ceiling on the normal offset, metres — an F1 floor sits ~40 mm off the tarmac. */
const MAX_NORMAL_BIAS = 0.05

// Metres of light-space headroom before each cascade box so casters above it still shadow it.
const CASTER_HEADROOM = 150

// `UniformsUtils.clone` shares non-Color/Vector values by reference, so every material sees this Float32Array.
const cascadeBreaks = new Float32Array(CASCADES * 2)

let csmInstalled = false

// `?csmdbg=1..9` selects debug views; mode 2 misleads, and modes 3+ require `?fx=0`.
const CSM_DEBUG = (() => {
  if (typeof location === 'undefined') return 0
  const v = new URLSearchParams(location.search).get('csmdbg')
  return v ? parseInt(v, 10) : 0
})()

const SHADOW_CALL =
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;'

/** Patch three's lighting chunks for CSM. Must run before the first compile. */
function installCascadeShadows() {
  if (csmInstalled) return
  csmInstalled = true

  const defines =
    `#define USE_CSM\n` +
    `#define CSM_CASCADES ${CASCADES}\n` +
    `#define CSM_FADE\n` +
    `#define CSM_SHADOW_FAR ${CASCADE_FAR.toFixed(1)}\n`

  THREE.ShaderChunk.lights_pars_begin = defines + CSMShader.lights_pars_begin

  // Three's CSM normalises view depth with per-material cameraNear/shadowFar uniforms; a compile-time constant avoids pushing them.
  let frag = CSMShader.lights_fragment_begin.replace(
    'float linearDepth = (vViewPosition.z) / (shadowFar - cameraNear);',
    'float linearDepth = ( vViewPosition.z ) / CSM_SHADOW_FAR;',
  )

  // Rain uses several short-range floodlights. Outside their radius the
  // incoming light is already zero, so the material BRDF has no contribution.
  frag = frag.replace(
    /(#if \( NUM_POINT_LIGHTS > 0 \)[\s\S]*?)(RE_Direct\( directLight[^;]*;)/,
    '$1if ( directLight.visible ) $2',
  )

  if (CSM_DEBUG) {
    if (frag.indexOf(SHADOW_CALL) < 0)
      console.warn('lighting: CSM debug patch missed the shadow call')
    const RAW =
      'float csmDbg = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n'
    let dbg: string | null
    if (CSM_DEBUG === 1) {
      dbg =
        'directLight.color = 3.0 * vec3( UNROLLED_LOOP_INDEX == 0 || UNROLLED_LOOP_INDEX == 3 ? 1.0 : 0.0, UNROLLED_LOOP_INDEX == 1 || UNROLLED_LOOP_INDEX == 3 ? 1.0 : 0.0, UNROLLED_LOOP_INDEX == 2 || UNROLLED_LOOP_INDEX == 3 ? 1.0 : 0.0 );'
    } else if (CSM_DEBUG === 2) {
      dbg = RAW + 'directLight.color = 3.0 * vec3( csmDbg, 0.0, 1.0 - csmDbg );'
    } else if (CSM_DEBUG === 3) {
      dbg = RAW + 'apexCsmDbg = vec3( csmDbg, 0.0, 1.0 - csmDbg );'
    } else if (CSM_DEBUG === 4) {
      dbg =
        RAW +
        'apexCsmDbg = clamp( vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w, 0.0, 1.0 );'
    } else if (CSM_DEBUG === 5) {
      // LessEqualCompare: a probe depth of 0.9999 passes only where the map is still at its cleared far value.
      dbg =
        RAW +
        'vec3 csmC = vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w;\n' +
        'apexCsmDbg = vec3( texture( directionalShadowMap[ i ], vec3( csmC.xy, 0.9999 ) ) );'
    } else {
      // 6-9 read out what the PRODUCTION shader did, not a substitute for it.
      dbg = null
    }
    if (dbg !== null) frag = frag.split(SHADOW_CALL).join(dbg)

    if (CSM_DEBUG === 8) {
      const MIX =
        'directLight.color = mix( prevColor, directLight.color, shouldFadeLastCascade ? ratio : 1.0 );'
      if (frag.indexOf(MIX) < 0)
        console.warn('lighting: csmdbg=8 missed the fade mix')
      frag = frag
        .split(MIX)
        .join(
          MIX +
            '\napexCsmDbg = directLight.color / max( prevColor, vec3( 1e-4 ) );',
        )
    }
    if (CSM_DEBUG === 9) {
      const BR = 'float blendRatio = shouldBlend ? ratio : 1.0;'
      if (frag.indexOf(BR) < 0)
        console.warn('lighting: csmdbg=9 missed the blend ratio')
      frag = frag.split(BR).join(BR + '\napexCsmDbg = vec3( blendRatio );')
    }

    if (CSM_DEBUG >= 3) {
      // `apexCsmDbg` must exist for every shader, lit or not; `common` is the only chunk they all include (it breaks the PMREM sky's MeshBasicMaterial).
      THREE.ShaderChunk.common =
        'vec3 apexCsmDbg = vec3( 0.0 );\n' + THREE.ShaderChunk.common
      const src =
        CSM_DEBUG === 6
          ? 'reflectedLight.directDiffuse * 3.0'
          : CSM_DEBUG === 7
            ? 'reflectedLight.indirectDiffuse * 3.0'
            : 'apexCsmDbg'
      THREE.ShaderChunk.dithering_fragment += `\n#ifdef RE_Direct\ngl_FragColor = vec4( ${src}, 1.0 );\n#endif\n`
    }
  }

  // Fade the live map before it is combined with the world-space static cache.
  // View depth keeps both sides of a cascade boundary at the same strength.
  THREE.ShaderChunk.lights_fragment_begin = frag.replaceAll(
    SHADOW_CALL,
    SHADOW_CALL.replace(
      'directionalLightShadow.shadowIntensity,',
      'directionalLightShadow.shadowIntensity * (1.0 - smoothstep(42.0, 150.0, vViewPosition.z)),',
    ),
  )

  for (const name of Object.keys(THREE.ShaderLib)) {
    const lib = THREE.ShaderLib[name]
    if (!lib || !lib.uniforms || !lib.uniforms.ambientLightColor) continue
    lib.uniforms.CSM_cascades = { value: cascadeBreaks }
  }
}

installCascadeShadows()

const _centre = new THREE.Vector3()
const _right = new THREE.Vector3()
const _up = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _camPos = new THREE.Vector3()
const _tmpFocus = new THREE.Vector3()
const _camDir = new THREE.Vector3()
const _colour = new THREE.Color()
const _envC = new THREE.Color()
const _envSky = new THREE.Color()
const _rayPerp = new THREE.Vector3()
const _rayOrigin = new THREE.Vector3()
const _rayDir = new THREE.Vector3()
const _camFwd = new THREE.Vector3()

const WORLD_UP = new THREE.Vector3(0, 1, 0)

/** 4300 K metal-halide, the colour every night circuit is lit with. */
const FLOODLIGHT_COLOUR = new THREE.Color(1.0, 0.93, 0.8)

const NEUTRAL_KEY = new THREE.Color(1, 1, 1)

/**
 * How far the sunlit key moves from the atmosphere's amber toward neutral.
 * The transmittance along the sun ray is a deep amber (1.00, 0.88, 0.72) even
 * with the sun at 36 deg, so every sunlit surface - road, grass, bodywork -
 * took the same yellow cast. A real sun that high is close to white, so the
 * key is white balanced; the night floodlights keep their own warm colour.
 */
const KEY_WHITE_BALANCE = 0.45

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
  cascadeFar?: number
  cascadeNear?: number
  splitLambda?: number
  mapSizes?: readonly number[]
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
  aerialStrength?: number
  aerialBrightness?: number
  aerialHeightScale?: number
  aerialSunGlow?: number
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

export class Lighting {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  sky: Sky

  cascadeFar: number
  cascadeNear: number
  splitLambda: number
  mapSizes: readonly number[]
  cascadeLights: THREE.DirectionalLight[]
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
  pmrem: THREE.PMREMGenerator
  envScene: THREE.Scene
  envRT: THREE.WebGLRenderTarget | null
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
  exposureOverride: number | null
  sunBoost: number
  shadowIntensity: number
  fillBoost: number
  exposureScale: number
  aerialStrength: number
  aerialBrightness: number
  aerialHeightScale: number
  aerialSunGlow: number
  keyDirection: THREE.Vector3
  _skyBase: number
  _lastApplied: number
  _splits: Float32Array
  keyIntensity?: number
  keyRescueDebug?: boolean
  keyProbeHits?: KeyProbeHit[]
  aerialApplied?: number
  _shadowSideAge?: number
  _shadowSideSeen?: WeakSet<THREE.Material>
  _focusMissAge?: number
  _cascadeFrame = 0
  private towerLightLimit = 4
  private shadowIntervals: readonly number[] = [1, 1, 1, 2]
  ev100?: number
  keyAmbientRatio?: number

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    sky: Sky,
    opts: LightingOptions = {},
  ) {
    this.renderer = renderer
    this.scene = scene
    this.sky = sky

    // Never larger than CASCADE_FAR: that constant is compiled into the shader.
    this.cascadeFar = Math.min(opts.cascadeFar ?? CASCADE_FAR, CASCADE_FAR)
    this.cascadeNear = opts.cascadeNear ?? 1.2
    // 0.92 is nearly a pure logarithmic split; the uniform term keeps cascade 0 from collapsing.
    this.splitLambda = opts.splitLambda ?? 0.92
    // Near cascades use 4096 for sharper contact shadows; the far cascade stays at 2048, where a car is only ~25 px tall beyond 78 m.
    this.mapSizes = opts.mapSizes ?? [4096, 4096, 4096, 2048]

    this.cascadeLights = []
    for (let i = 0; i < CASCADES; i++) {
      const l = new THREE.DirectionalLight(0xffffff, 3.4)
      l.name = `SunCascade${i}`
      l.castShadow = true
      l.shadow.mapSize.set(this.mapSizes[i], this.mapSizes[i])
      l.shadow.camera.near = 1
      l.shadow.camera.far = 4000
      l.shadow.bias = -0.00008
      l.shadow.normalBias = 0.02
      // Three 0.185 folds PCFSoft into PCF; `radius` is the kernel spread in texels, so values above ~1.6 blur contact into bruise.
      l.shadow.radius = [1.05, 1.2, 1.1, 1.0][i]
      // Near cascades update every frame; far cascades stagger in _fitCascades().
      l.shadow.autoUpdate = i < 2
      l.target.position.set(0, 0, 0)
      scene.add(l, l.target)
      this.cascadeLights.push(l)
    }

    this.sun = this.cascadeLights[0]

    this.fill = new THREE.HemisphereLight(0x9fc0ff, 0x2a2622, 0.35)
    scene.add(this.fill)

    // Two cross-lit, non-shadowing night floodlight banks, added after the cascades so three's uniform packing keeps shadow casters in the first four slots.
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

    this.pmrem = new THREE.PMREMGenerator(renderer)
    this.pmrem.compileEquirectangularShader()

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
    this.exposureOverride = null

    // -- SUN / SKY RATIO ----------------------------------------------------
    // Raises only the key so shadows read; the IBL already carries the sky's share in `_skyBase`, and this ratio is tuned as a pair with `environmentIntensity`.
    this.sunBoost = opts.sunBoost ?? 5.1
    this.shadowIntensity = opts.shadowIntensity ?? 1.0
    this.fillBoost = opts.fillBoost ?? 1.0
    this.exposureScale = opts.exposureScale ?? 1.0

    // -- aerial perspective -------------------------------------------------
    // 0.90 approximates the 30-40% haze of a real photograph at 2 km without erasing the sky's colour.
    this.aerialStrength = opts.aerialStrength ?? 0.9
    this.aerialBrightness = opts.aerialBrightness ?? 1.0
    this.aerialHeightScale = opts.aerialHeightScale ?? 850
    this.aerialSunGlow = opts.aerialSunGlow ?? 0.13

    const q = new URLSearchParams(
      typeof location !== 'undefined' ? location.search : '',
    )
    if (q.has('exposure'))
      this.exposureOverride = parseFloat(q.get('exposure')!)
    if (q.get('csm') === '0')
      for (const l of this.cascadeLights) l.castShadow = l === this.sun

    /** Direction the key light comes FROM: the sun by day, the main floodlight bank at night. */
    this.keyDirection = new THREE.Vector3().copy(sky.sunDirection)
    this._skyBase = this.sun.intensity
    this._lastApplied = this.sun.intensity

    this._splits = new Float32Array(CASCADES + 1)
    this._computeSplits()
    // After `keyDirection` / `_skyBase` exist — the floor is tinted from them.
    this._buildEnvGround()
    this.syncToSky()
  }

  setCamera(camera: THREE.PerspectiveCamera): this {
    this._camera = camera
    this._computeSplits()
    return this
  }

  /** Blend of the logarithmic split (matches perspective texel density) and the uniform split (stops the near cascade collapsing). */
  _computeSplits(): void {
    const n = this.cascadeNear
    const f = this.cascadeFar
    const l = this.splitLambda
    for (let i = 0; i <= CASCADES; i++) {
      const t = i / CASCADES
      const log = n * Math.pow(f / n, t)
      const uni = n + (f - n) * t
      this._splits[i] = l * log + (1 - l) * uni
    }
    this._splits[0] = n
    this._splits[CASCADES] = f
    // Normalise by the shader's baked `CSM_SHADOW_FAR`, not `this.cascadeFar`.
    for (let i = 0; i < CASCADES; i++) {
      cascadeBreaks[i * 2] = this._splits[i] / CASCADE_FAR
      cascadeBreaks[i * 2 + 1] = this._splits[i + 1] / CASCADE_FAR
    }
    // First cascade starts at the camera so the car's own shadow does not vanish when the chase camera is close.
    cascadeBreaks[0] = 0
    // The last cascade is the shader's catch-all and its CSM_FADE ramp derives from this edge, so it must read 1.0.
    cascadeBreaks[CASCADES * 2 - 1] = 1
  }

  /** Bounding sphere of camera-space frustum slice [near, far]; its radius depends only on slice bounds and lens, keeping the cascade rotationally stable. */
  _sliceSphere(near: number, far: number, out: THREE.Vector3): number {
    const cam = this._camera!
    const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5))
    const k = Math.sqrt(1 + cam.aspect * cam.aspect) * tanV
    const k2 = k * k
    let centreZ, radius
    if (k2 >= (far - near) / (far + near)) {
      centreZ = far
      radius = far * k
    } else {
      centreZ = 0.5 * (far + near) * (1 + k2)
      radius =
        0.5 *
        Math.sqrt(
          (far - near) * (far - near) +
            2 * (far * far + near * near) * k2 +
            (far + near) * (far + near) * k2 * k2,
        )
    }
    cam.getWorldPosition(_camPos)
    cam.getWorldDirection(_camDir)
    out.copy(_camPos).addScaledVector(_camDir, centreZ)
    return radius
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

    for (const l of this.cascadeLights) {
      l.color.copy(_colour)
      l.shadow.intensity = this.shadowIntensity
    }
    this._applyKeyIntensity()

    this.fill.color.copy(s.skyColour()).lerp(FLOODLIGHT_COLOUR, night * 0.8)
    this.fill.groundColor.setRGB(
      0.1 + 0.06 * i,
      0.09 + 0.05 * i,
      0.08 + 0.04 * i,
      THREE.LinearSRGBColorSpace,
    )
    // The IBL carries the sky, so by day the unoccludable hemisphere fill is only a halved bounce trim; at night it stands in for stadium spill.
    this.fill.intensity = (0.055 + 0.05 * i) * this.fillBoost + night * 0.55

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
    for (const l of this.cascadeLights) l.intensity = key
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

  /** Metered exposure in scene-referred units, meaningful only against the calibration in `exposureBias`; a non-null `exposureOverride` bypasses metering. */
  _updateExposure(): void {
    if (this.exposureOverride !== null) {
      this.renderer.toneMappingExposure = this.exposureOverride
      return
    }
    const s = this.sky
    const sunLum =
      0.2126 * this.sun.color.r +
      0.7152 * this.sun.color.g +
      0.0722 * this.sun.color.b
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
      this.envRT = this.pmrem.fromScene(this.envScene, 0.0, 0.5, 2000)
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
    this._updateAerial()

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
    const on = level > 0.01 && this._towerSpots.length > 0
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

  /** `WebGLShadowMap` draws FrontSide casters with BackSide, culling single-sided aero and writing a tyre's bottom on the ground, so contact shadows vanish. `DoubleSide` writes the nearest surface along the light ray; the normal offset above handles the acne that re-exposes. */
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
        if (m.shadowSide === null || m.shadowSide === undefined)
          m.shadowSide = THREE.DoubleSide
      }
    })
  }

  _fitCascades(): void {
    const dir = this.keyDirection

    _fwd.copy(dir).multiplyScalar(-1).normalize()
    if (Math.abs(_fwd.y) > 0.999) _right.set(1, 0, 0)
    else _right.copy(WORLD_UP).cross(_fwd).normalize()
    _up.copy(_fwd).cross(_right).normalize()

    // Light-space headroom lets a caster above the cascade box still shadow into it; the low-sun run grows as elevation drops.
    const head = THREE.MathUtils.clamp(
      CASTER_HEADROOM / Math.max(dir.y, 0.1),
      170,
      1400,
    )

    // Slope proxy for depth bias: a horizontal plane's shadow-map gradient is cot(elevation), and three's `getShadow` lacks depth derivatives, so elevation stands in (capped at 4).
    const slope = Math.min(
      4.0,
      Math.sqrt(Math.max(0, 1 - dir.y * dir.y)) / Math.max(dir.y, 0.15),
    )

    let bestFocusSlack = Infinity
    const frame = this._cascadeFrame++

    for (let i = 0; i < CASCADES; i++) {
      const light = this.cascadeLights[i]
      // Keep each cached shadow map locked to the frustum that produced it.
      const stride = this.shadowIntervals[i]
      if (frame >= 4 && frame % stride !== 0) continue
      if (!light.shadow.autoUpdate) light.shadow.needsUpdate = true
      let radius
      if (this._camera) {
        radius = this._sliceSphere(
          this._splits[i],
          this._splits[i + 1],
          _centre,
        )
      } else {
        radius = this._splits[i + 1]
        _centre.copy(this._focus)
      }

      // Do not offset cascades along the view vector beyond the slice sphere's centre, since that moves the box out of its shader depth band; tighten cascades with a shorter ladder instead.

      const texel = (radius * 2) / light.shadow.mapSize.x
      const cx = Math.round(_centre.dot(_right) / texel) * texel
      const cy = Math.round(_centre.dot(_up) / texel) * texel
      const cz = _centre.dot(_fwd)
      _centre
        .copy(_right)
        .multiplyScalar(cx)
        .addScaledVector(_up, cy)
        .addScaledVector(_fwd, cz)

      const back = radius + head
      light.position.copy(_centre).addScaledVector(dir, back)
      light.target.position.copy(_centre)
      light.target.updateMatrixWorld()

      const c = light.shadow.camera
      const far = back + radius
      if (c.right !== radius || c.far !== far) {
        c.left = -radius
        c.right = radius
        c.top = radius
        c.bottom = -radius
        // Ortho depth is linear and the map uses a 24-bit depth texture, so this range is for bias sanity; `shadow.bias` is normalised depth and divided by it below.
        c.near = 1
        c.far = far
        c.updateProjectionMatrix()
      }

      // Normal offset follows texel size to suppress acne, capped at MAX_NORMAL_BIAS so contact shadows do not slide off; depth bias handles the rest.
      // Keep the near cascade closer to the tyre footprint on the tarmac.
      const normalOffset = i === 0 ? texel * 0.8 : texel
      light.shadow.normalBias = Math.min(
        MAX_NORMAL_BIAS,
        Math.max(0.006, normalOffset),
      )
      // Compute depth bias as a world offset, then convert to this cascade's normalised [0,1] depth; the same literal would mean 3 cm in one cascade and 50 cm in another.
      const worldBias = (light.shadow.radius + 0.5) * texel * slope + 0.006
      light.shadow.bias = -worldBias / (far - c.near)

      if (this._camera) {
        // Test the focus against the cascade's actual ortho box, not the slice sphere; the box spans `back +- radius` along the light axis.
        _tmpFocus.subVectors(this._focus, _centre)
        const slack = Math.max(
          Math.abs(_tmpFocus.dot(_right)) - radius,
          Math.abs(_tmpFocus.dot(_up)) - radius,
          Math.abs(_tmpFocus.dot(_fwd)) - radius,
        )
        if (slack < bestFocusSlack) bestFocusSlack = slack
      }
    }

    // Debug assert: the focus must lie inside some cascade box, which is not centred on the focus, or the subject receives no shadows.
    if (bestFocusSlack > 0) {
      this._focusMissAge = (this._focusMissAge ?? 0) + 1
      if (this._focusMissAge % 120 === 1) {
        console.warn(
          `lighting: shadow focus is ${bestFocusSlack.toFixed(1)} m outside every cascade box ` +
            `(focus ${this._focus.x.toFixed(0)},${this._focus.y.toFixed(0)},${this._focus.z.toFixed(0)})`,
        )
      }
    } else {
      this._focusMissAge = 0
    }
  }

  _updateAerial(): void {
    const s = this.sky
    const k = s.uniforms.uIntensity.value * this.aerialBrightness
    const d = s.sunDirection
    aerialUniforms.sunDir[0] = d.x
    aerialUniforms.sunDir[1] = d.y
    aerialUniforms.sunDir[2] = d.z

    const z = s.zenithRadiance,
      h = s.horizonRadiance,
      g = s.sunHazeRadiance
    aerialUniforms.zenith[0] = z.r * k
    aerialUniforms.zenith[1] = z.g * k
    aerialUniforms.zenith[2] = z.b * k
    aerialUniforms.horizon[0] = h.r * k
    aerialUniforms.horizon[1] = h.g * k
    aerialUniforms.horizon[2] = h.b * k
    aerialUniforms.sunHaze[0] = g.r * k
    aerialUniforms.sunHaze[1] = g.g * k
    aerialUniforms.sunHaze[2] = g.b * k

    aerialUniforms.params[0] = this.aerialStrength
    aerialUniforms.params[1] = this.aerialHeightScale
    aerialUniforms.params[2] = this.aerialSunGlow * Math.max(0, d.y + 0.12)
    // Read-back for the harness: proves the shared uniform array this file writes is the one the materials sample.
    this.aerialApplied = aerialUniforms.params[0]
  }

  get shadowsReady(): boolean {
    return this.cascadeLights.every(
      (light) => !light.castShadow || light.shadow.map !== null,
    )
  }

  setReducedDetail(reduced: boolean): void {
    this.towerLightLimit = reduced ? 3 : 4
    // Ultra uses small distant maps and refreshes them each frame, so fast
    // moving cars and overlapping cascades agree on the shadow position.
    this.shadowIntervals = reduced ? [1, 1, 1, 1] : [1, 1, 1, 2]
    this.cascadeLights.forEach((light, i) => {
      light.shadow.autoUpdate = i < 2 && this.shadowIntervals[i] === 1
    })
    this.invalidateShadows()
  }

  /** Force all shadow cascades to re-render cleanly (e.g. after a weather switch). */
  invalidateShadows(): void {
    this._cascadeFrame = 0
    for (const l of this.cascadeLights) l.shadow.needsUpdate = true
  }

  setEnvironmentIntensity(v: number): void {
    this.environmentIntensity = v
    this.scene.environmentIntensity = v
  }

  dispose(): void {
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
