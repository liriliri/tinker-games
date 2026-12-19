/**
 * FORMULA GP — key light, cascaded shadows, IBL and exposure.
 *
 * Conventions other modules depend on: CSM replaces the `lights_pars_begin` /
 * `lights_fragment_begin` chunks globally, never per material;
 * `environmentIntensity` is a RATIO, `baseEnvironmentIntensity` the calibrated
 * absolute, `sunBoost` the key's share of the illuminance.
 */

import * as THREE from 'three'
import { CSMShader } from 'three/addons/csm/CSMShader.js'
import type { CSMShader as CSMShaderChunks } from 'three/addons/csm/CSMShader.js'
import { Sky, aerialUniforms } from './sky'

// @types/three declares CSMShader as an interface only; the addon exports the runtime chunk object under the same name.
declare module 'three/addons/csm/CSMShader.js' {
  export const CSMShader: CSMShaderChunks
}

const CASCADES = 4

/** View depth (metres) the cascade ladder spans. **Baked into the shader** as
 *  `CSM_SHADOW_FAR`, so the CPU-side splits MUST be normalised by this exact
 *  number. */
const CASCADE_FAR = 260

/** Hard ceiling on the normal offset, metres — an F1 floor sits ~40 mm off the tarmac. */
const MAX_NORMAL_BIAS = 0.05

// Metres of light-space headroom in front of each cascade box, so a caster ABOVE
// the box still throws its shadow into it (measured along the light axis).
const CASTER_HEADROOM = 150

// `UniformsUtils.clone` assigns anything that is not a Color or Vector BY
// REFERENCE — this Float32Array is shared by every material in the scene.
const cascadeBreaks = new Float32Array(CASCADES * 2)

let csmInstalled = false

// `?csmdbg=1` selected cascade, `=2` shadow test, `=3` RAW shadow term, `=4`
// shadow coordinate, `=5` shadow-map occupancy, `=6`/`=7` direct/indirect
// diffuse, `=8` shadow factor, `=9` cross-fade weight. Mode 2 misleads; 3+ need `?fx=0`.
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

  // three's CSM normalises view depth with cameraNear/shadowFar uniforms, which would have to be pushed per material; a compile-time constant avoids that.
  let frag = CSMShader.lights_fragment_begin.replace(
    'float linearDepth = (vViewPosition.z) / (shadowFar - cameraNear);',
    'float linearDepth = ( vViewPosition.z ) / CSM_SHADOW_FAR;',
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
      // `apexCsmDbg` must exist for EVERY shader, lit or not — `common` is the
      // only chunk they all include (it breaks the PMREM sky's MeshBasicMaterial).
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

  THREE.ShaderChunk.lights_fragment_begin = frag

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

// Hemispherical albedo of the world as the IBL sees it: half tarmac (0.07), half grass/gravel (0.16) — area-weighted mean ~0.11.
const ENV_GROUND_ALBEDO = new THREE.Color(0.112, 0.116, 0.098)

// The 0-8 deg band is barriers/hoardings/grandstands: VERTICAL, so ~half sky at a
// grazing angle, but 3-4x the ground's albedo — brighter and warmer than the floor.
const ENV_BAND_ALBEDO = new THREE.Color(0.2, 0.192, 0.176)
const ENV_BAND_ELEVATION = 8 // degrees
const ENV_GROUND_RADIUS = 900 // metres; inside the PMREM camera's 2000 m far plane

// Radial segments of the horizon band, i.e. its azimuthal resolution.
const ENV_BAND_SEGMENTS = 48

// A vertical surface sees a bit over half the sky (the rest is ground, carried by the bounce term) — this converts hemispherical sky irradiance into the band's.
const ENV_BAND_SKY_VIEW = 0.55

/**
 * THE FLOOR IS RADIANCE, AND `environmentIntensity` IS APPLIED TO IT TWICE: the
 * floor's radiance already contains `PI * avgLum * environmentIntensity`, and
 * the PMREM multiplies by `scene.environmentIntensity` AGAIN — so the floor
 * scaled with env SQUARED while the sky scaled linearly. The sky term is
 * divided back out once, a single explicit gain sits in front of it, and the
 * gain is not 1 because the 900 m sphere stands in for a world much closer and
 * brighter than a 0.11-albedo plane at infinity.
 */
const ENV_BOUNCE_GAIN = 3.5

// Scene children the eclipse probe treats as occluders — ONLY the big opaque
// architecture: `CatchFence`/`Hoarding` are thin alpha-tested sheets (a raycast
// hits a hole), `Trees` are alpha-tested cards. `Terrain`/`SpectatorEstate`
// came off on COST: a brute-force raycast took the probe from 40 ms to 2.1 s.
const KEY_RESCUE_ROOTS = ['Grandstands', 'PitLane', 'Towers']

const KEY_RESCUE_MIN_ELEVATION = 8

const KEY_RESCUE_MIN_DISTANCE = 6

const KEY_RESCUE_RANGE = 400

// Fraction of the probe bundle that must be blocked before the key is declared eclipsed; the gap between the two is deliberate hysteresis.
const KEY_RESCUE_TRIGGER = 0.99
const KEY_RESCUE_ACCEPT = 0.2

interface LightingOptions {
  shadowMapSize?: number
  shadowRadius?: number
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
  aerialStrength?: number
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

  cascadeCount: number
  cascadeFar: number
  cascadeNear: number
  splitLambda: number
  mapSizes: readonly number[]
  cascadeLights: THREE.DirectionalLight[]
  sun: THREE.DirectionalLight
  fill: THREE.HemisphereLight
  floodlights: THREE.DirectionalLight[]
  floodBoost: number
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
  aerialStrength: number
  aerialHeightScale: number
  aerialSunGlow: number
  keyDirection: THREE.Vector3
  _skyBase: number
  _weatherScale: number
  _lastApplied: number
  _splits: Float32Array
  keyIntensity?: number
  keyRescueDebug?: boolean
  keyProbeHits?: KeyProbeHit[]
  aerialApplied?: number
  _shadowSideAge?: number
  _shadowSideSeen?: WeakSet<THREE.Material>
  _focusMissAge?: number
  ev100?: number
  keyAmbientRatio?: number
  cascadeDistance?: number

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    sky: Sky,
    opts: LightingOptions = {},
  ) {
    this.renderer = renderer
    this.scene = scene
    this.sky = sky

    this.cascadeCount = CASCADES
    // Never larger than CASCADE_FAR: that constant is compiled into the shader.
    this.cascadeFar = Math.min(opts.cascadeFar ?? CASCADE_FAR, CASCADE_FAR)
    this.cascadeNear = opts.cascadeNear ?? 1.2
    // 0.92 is nearly a pure logarithmic split; the uniform term only stops cascade 0 collapsing (at 0.86 it pushed the first break out to 27 m).
    this.splitLambda = opts.splitLambda ?? 0.92
    // Resolution is the ONLY lever left on shadow sharpness once the ladder is
    // right: the texel-to-pixel ratio at a cascade's near edge is set by the
    // split ratio r = (far/near)^(1/N), ~2.9 here — 2.6-3.1 screen pixels per
    // shadow texel at 2048. Doubling the three cascades covering 0-78 m takes
    // that to ~1.4 px, the difference between a soft grey bruise and a contact
    // shadow. The far cascade stays at 2048: at 78 m+ a car is 25 px tall.
    // MEASURED COST on an M3 Max: 4096/4096/4096/2048 = 21.3 / 24.7 ms vs
    // 2048 x4 = 20.7 / 24.1 ms — the upgrade is ~0.6-1.0 ms.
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
      // three 0.185 folds PCFSoft into PCF, so `radius` is the PCF kernel spread
      // IN TEXELS over a 5-tap Vogel disk — over ~1.6 turns contact into bruise.
      l.shadow.radius = [1.3, 1.2, 1.1, 1.0][i]
      l.shadow.autoUpdate = true
      l.target.position.set(0, 0, 0)
      scene.add(l, l.target)
      this.cascadeLights.push(l)
    }

    // The key light; other modules (weather) write `lighting.sun.intensity`.
    this.sun = this.cascadeLights[0]

    this.fill = new THREE.HemisphereLight(0x9fc0ff, 0x2a2622, 0.35)
    scene.add(this.fill)

    // Night race floodlight banks: two cross-lit, non-shadowing directionals,
    // added AFTER the cascades so three's uniform packing keeps the
    // shadow-casting lights in the first four slots.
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

    // Own scene so nothing else leaks into the IBL; the mesh shares the sky's uniforms but compiles at a much lower step count.
    this.envScene = new THREE.Scene()
    this.envScene.add(sky.envMesh)

    this.envRT = null
    this._focus = new THREE.Vector3()
    this._camera = null
    this._envDirty = true
    this._envAge = 1e9
    this.envRefreshInterval = opts.envRefreshInterval ?? 3.0
    // THE SKY'S SHARE OF THE ILLUMINANCE — one decision with `sunBoost`.
    // TWO FIELDS, ONE OWNER EACH. `baseEnvironmentIntensity` is the CALIBRATION
    // — it pairs with `sunBoost` and nothing outside this file may write it.
    // `environmentIntensity` is the LIVE value: `weather.js` scales it per
    // preset (`envScale`, a RATIO, 1.00 for dry) via `setEnvironmentIntensity`,
    // which takes an ABSOLUTE — so the calibration must never be written there.
    //
    // MEASURED over the nine capture shots, % of pixels below L=6:
    //   env 1.70   front 2.49 %   wheel 18.10 %   hud 7.62 %   2 cells lost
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

    // CALIBRATION. `exposureBias` is not a taste knob, it is the constant that
    // makes the metered EV land on the tone map, so it is only meaningful
    // against measured scene radiances. At 15:20 with the sky fixed: asphalt
    // 0.06-0.24, white kerb paint 0.55, sunlit cumulus 0.3-2.8, sun disc 19;
    // an 18% grey in that light is ~0.19 and the ACES fit wants ~0.21.
    this.exposureBias = opts.exposureBias ?? 4.85
    this.adaptation = opts.adaptation ?? 0.72 // 1 = full auto-exposure, 0 = fixed
    this.referenceEV = opts.referenceEV ?? 1.35 // metered EV100 of a clear noon
    this.exposureRange = [0.35, 6.0]
    this.exposureOverride = null

    // -- SUN / SKY RATIO ----------------------------------------------------
    //
    // The number that decides whether a shadow READS. Measured off `grid`:
    // sunlit tarmac 0.078 display-linear, the same tarmac with the key at zero
    // 0.026 — 3.0:1, so a perfect shadow could only ever be 1.6 stops down.
    // The IBL is NOT what is wrong (`_skyBase` cannot change — weather.js
    // round-trips through it), so the boost lives here.
    //
    // Swept as a PAIR (the sunlit level has to stay put) — `grid`
    // direct:ambient by key-off difference, plus `chase` crushed-black share:
    //     env 1.70  sun 5.10   5.8:1   chase L<6 = 4.86 %   <- shipped
    //
    // 5.1 with env 1.70 puts the 36-38 deg suns at 5.79 (grid) and 5.48
    // (chase) — inside the window and inside the physics.
    this.sunBoost = opts.sunBoost ?? 5.1

    // -- aerial perspective -------------------------------------------------
    // 0.90 lands nearer the 30-40% haze a photograph shows at 2 km; 1.55 put
    // ~75% on and erased the sky's own colour.
    this.aerialStrength = opts.aerialStrength ?? 0.9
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
    this._skyBase = this.sun.intensity // what the sky alone asks for
    this._weatherScale = 1 // what weather.js last multiplied it by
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
    // NORMALISE BY THE SHADER'S CONSTANT, not by `this.cascadeFar`: the shader uses `CSM_SHADOW_FAR` baked at install time.
    for (let i = 0; i < CASCADES; i++) {
      cascadeBreaks[i * 2] = this._splits[i] / CASCADE_FAR
      cascadeBreaks[i * 2 + 1] = this._splits[i + 1] / CASCADE_FAR
    }
    // The first cascade has to start at the camera or the car's own shadow
    // vanishes when the chase camera is close.
    cascadeBreaks[0] = 0
    // The last cascade is the shader's catch-all (`|| i == CSM_CASCADES - 1`),
    // and its CSM_FADE ramp is derived from this edge. It must read 1.0.
    cascadeBreaks[CASCADES * 2 - 1] = 1
  }

  /** Bounding sphere of the frustum slice [near, far], in camera space. The
   *  radius depends only on the slice bounds and the lens — that rotational
   *  invariance is what makes the cascade stable. */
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

  setCascade(radius: number, distance?: number): this {
    // Interpreted as "the near cascade should cover `radius` metres"; the rest
    // of the split scheme scales with it. Clamped to CASCADE_FAR (compiled in).
    this.cascadeFar = THREE.MathUtils.clamp(radius * 10, 90, CASCADE_FAR)
    if (distance) this.cascadeDistance = distance
    this._computeSplits()
    return this
  }

  setShadowFocus(v: THREE.Vector3): void {
    this._focus.copy(v)
  }

  syncToSky(): this {
    const s = this.sky
    const i = s.sunIntensity()
    const night = s.uniforms.uNight.value

    s.sunColour(_colour)
    if (night > 0.01) _colour.lerp(FLOODLIGHT_COLOUR, night)

    // Keep the exact shape of the formula weather.js multiplies, so its writes
    // stay meaningful; the night floodlight bank is added on top of it.
    this._skyBase = 0.35 + 3.6 * i
    this.floodBoost = night * 3.1

    // At night the key stops being the sun: a floodlight bank sits high and to
    // one side so the cars still throw the hard, short shadows a night race has.
    if (night > 0.5) {
      const az = THREE.MathUtils.degToRad(s.azimuth + 52)
      this.keyDirection
        .set(Math.sin(az) * 0.52, 0.85, Math.cos(az) * 0.52)
        .normalize()
    } else {
      this.keyDirection.copy(s.sunDirection)
    }

    for (const l of this.cascadeLights) l.color.copy(_colour)
    this._applyKeyIntensity()

    this.fill.color.copy(s.skyColour()).lerp(FLOODLIGHT_COLOUR, night * 0.8)
    this.fill.groundColor.setRGB(
      0.1 + 0.06 * i,
      0.09 + 0.05 * i,
      0.08 + 0.04 * i,
      THREE.LinearSRGBColorSpace,
    )
    // The IBL already carries the sky; the hemisphere is only a bounce trim by
    // day, but at night it stands in for the stadium's own spill. The day term
    // is halved because a HemisphereLight is the one term NOTHING can occlude —
    // every unit of it is a unit a cast shadow can never remove.
    this.fill.intensity = 0.055 + 0.05 * i + night * 0.55

    for (const l of this.floodlights) l.intensity = night * 1.35
    for (const l of this.floodlights) l.color.copy(FLOODLIGHT_COLOUR)

    this._envDirty = true
    this._updateExposure()
    return this
  }

  /**
   * `_skyBase` has to keep the literal shape `0.35 + 3.6 * sunIntensity()`:
   * `weather.js` writes its own copy into `sun.intensity` and `update()`
   * divides by `_skyBase` to recover the cloud scale, so `sunBoost` is applied
   * on the way OUT and never folded into `_skyBase`.
   */
  _applyKeyIntensity(): void {
    const key =
      this._skyBase * this._weatherScale * this.sunBoost + this.floodBoost
    for (const l of this.cascadeLights) l.intensity = key
    this._lastApplied = key
    this.keyIntensity = key
  }

  /** Unit direction toward a sun at (elevation, azimuth) in DEGREES. Matches `Sky.setSun`'s `setFromSphericalCoords(1, 90 - el, az)`. */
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

  /**
   * Fraction of a six-ray bundle from the shadow focus that circuit architecture
   * blocks. Returns -1 while the world does not exist yet (boot), which is NOT
   * the same as 0 and must never be cached as a decision. Two heights (0.45 m —
   * a floor/diffuser, 1.05 m — the roll hoop) at three lateral offsets.
   */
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

  /**
   * THE KEY HAS TO REACH THE SUBJECT.
   *
   * `stageSun` in `core/engine.js` authors each shot's key as a bearing off the
   * ROAD and cannot know what is BUILT beside it: at the start line the main
   * grandstand stands ~10 m off a 13.4 m track and is ~15 m tall, so the
   * authored bearing lays 19 m of roof shadow across the racing surface.
   * Measured with `tools/_r5lt.mjs` (capture, re-render with the cascade lights
   * at zero and difference): two tarmac patches in `grid` came back at
   * direct:ambient 1.00 and 1.01. Not a weak key — no key.
   *
   * The rescue mirrors the authored bearing about the VIEW AXIS, then lifts the
   * sun, then falls back to the authored bearing. It moves the SKY, not just
   * the light, and is cached against the AUTHORED (elevation, azimuth) so it
   * cannot flip while driving.
   */
  _rescueKey(): boolean {
    if (!this.keyRescue || !this._camera) return false
    const s = this.sky
    if ((s.uniforms?.uNight?.value ?? 0) > 0.3) return false
    const el = s.elevation,
      az = s.azimuth
    if (!(el > KEY_RESCUE_MIN_ELEVATION)) return false

    // A running time-of-day cycle would mint a new entry every frame; the cache is for stability across a handful of staged suns.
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
    if (f0 < 0) return false // world not built yet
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

  /**
   * Metered exposure. `luminance` is scene-referred (the sky shader's units),
   * so EV100 is only meaningful up to the calibration in `exposureBias`.
   */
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
      this._skyBase * this._weatherScale * this.sunBoost * sunLum * cosGround +
      this.floodBoost * cosKey
    const ambient =
      (s.averageLuminance() * this.environmentIntensity + this.fill.intensity) *
      Math.PI
    // Reflected luminance off an 18% grey Lambertian ground.
    const sceneLuminance = (0.18 * (direct + ambient)) / Math.PI

    /**
     * THE NUMBER FINDING 2 IS ABOUT, in SCENE-REFERRED units — direct against
     * sky+bounce irradiance on a horizontal surface, exactly what a cast shadow
     * removes. Do not tune it off the framebuffer: the ACES shoulder compresses a
     * sunlit road far harder than the shadow beside it.
     */
    this.keyAmbientRatio = direct / Math.max(ambient, 1e-6)

    const ev100 = Math.log2((Math.max(sceneLuminance, 1e-5) * 100) / 12.5)
    const target =
      this.referenceEV +
      (ev100 - this.referenceEV) * this.adaptation -
      (s.exposureCompensation ?? 0)
    this.ev100 = target

    const e = this.exposureBias / (1.2 * Math.pow(2, target))
    this.renderer.toneMappingExposure = THREE.MathUtils.clamp(
      e,
      this.exposureRange[0],
      this.exposureRange[1],
    )
  }

  /**
   * THE IBL NEEDS A FLOOR. `pmrem.fromScene` renders a cube from the origin of
   * `envScene`, so with only the sky mesh in there every face — including the
   * one pointing at the tarmac — comes back full sky radiance: surfaces are lit
   * from below as hard as from above. No horizon in the reflection is the
   * single biggest tell against a real broadcast frame.
   *
   * So: a hemispherical floor plus a low band standing in for the barriers,
   * hoardings, garages and grandstands. Both are unlit `MeshBasicMaterial` —
   * they ARE radiance, not albedo.
   */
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

    // Trackside band, 0 to ENV_BAND_ELEVATION degrees: an open cylinder on the
    // horizon, VERTEX COLOURED because a horizon ring is not one colour.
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

  /**
   * Re-tint the IBL floor from the current lighting. The floor is a Lambertian
   * patch of the world, so its radiance is `albedo * E / PI` where `E` is the
   * irradiance landing on it: the key at its own elevation, the sky's
   * hemispherical irradiance (`PI * averageLuminance`) and the hemisphere fill
   * — the same numbers the exposure meter uses, so the floor never drifts out
   * of step with the frame it is lighting.
   *
   * Divided by `environmentIntensity` once — see ENV_BOUNCE_GAIN. Measured on
   * `chase` as the share of pixels under sRGB L=6 with the sky's share cut to
   * buy shadow contrast: gain 1.0 = 4.9 %, 3.0 = 2.1 %. The shipping pair
   * `sun 5.1 env 1.70 bounce 3.5` lands at chase L<6 4.86 % / clip 3.58 %.
   *
   * THE HORIZON BAND IS NOT ONE COLOUR: a grid photograph has a warm wall down
   * one side and a cool one down the other, and that split is most of the
   * ambient SHAPE on a car shot from behind — a flat band is a light box.
   */
  _updateEnvGround(): void {
    if (!this.envGround) return
    const s = this.sky
    const key = this.keyIntensity ?? this._lastApplied
    const cos = Math.max(0, this.keyDirection.y)
    const env = Math.max(this.environmentIntensity, 1e-3)
    const skyIrr = Math.PI * s.averageLuminance() * env + this.fill.intensity

    // E, spectrally: the key carries the sun/floodlight colour, the ambient the
    // sky's. (`THREE.Color` has no addScaledVector.) `inv` folds in the 1/PI of
    // a Lambertian, the division that undoes the second application of
    // `environmentIntensity`, and the measured gain.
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

    // Horizontal bearing of the key. A vertical surface's normal has no Y, so
    // only the horizontal part of the light direction can land on it.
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
      // Soft wrap rather than a hard clamp: a hard max(0, .) put a visible seam
      // in the flank reflection where the band's lit half met its dark half.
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
    this.envRT = this.pmrem.fromScene(this.envScene, 0.0, 0.5, 2000)
    this.scene.environment = this.envRT.texture
    this.scene.environmentIntensity = this.environmentIntensity
    this.scene.background = null // the sky mesh draws the background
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

    // weather.js writes `sun.intensity` directly with its own copy of the
    // `0.35 + 3.6 * sunIntensity()` formula times a cloud-cover scale. Read it
    // back AS A SCALE, so the night floodlight bank survives and rain dimming
    // still works.
    if (Math.abs(this.sun.intensity - this._lastApplied) > 1e-6) {
      this._weatherScale = THREE.MathUtils.clamp(
        this.sun.intensity / Math.max(this._skyBase, 1e-4),
        0,
        1.5,
      )
      this._applyKeyIntensity()
      this._updateExposure()
    } else {
      this._applyKeyIntensity()
    }

    this._applyShadowSide()
    this._fitCascades()
    this._updateAerial()

    if (this._envDirty || this._envAge > this.envRefreshInterval)
      this.refreshEnvironment()
  }

  /**
   * SHADOW-CASTING FACE POLICY — the other half of the missing contact shadow.
   *
   * `WebGLShadowMap` renders casters with `shadowSide[material.side]`, which for
   * a FrontSide material is **BackSide**. That costs two things this game
   * cannot afford: a tyre resting on tarmac has its BOTTOM written, coincident
   * with the ground it stands on, so any bias declares the ground unoccluded
   * and a wheel never gets a contact patch; and thin single-sided aero has no
   * back face toward the sun, so it is culled out of the map entirely and casts
   * NOTHING — the missing "dark wedge under the floor".
   *
   * `DoubleSide` writes the nearest surface along the light ray — what a shadow
   * map is supposed to contain. The acne it re-exposes is what the normal
   * offset above is for.
   */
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

    // Light-space headroom, so a caster above a box still reaches into it. At a low sun the same clearance needs a longer run, hence the elevation sine.
    const head = THREE.MathUtils.clamp(
      CASTER_HEADROOM / Math.max(dir.y, 0.1),
      170,
      1400,
    )

    // Slope proxy for the depth bias. The dominant receiver is the ground, and
    // a horizontal plane lit from elevation e has a shadow-map depth gradient
    // of cot(e) metres per metre. three's `getShadow` has no ddx/ddy of depth,
    // so the light's elevation is a good stand-in. Capped at 4.
    const slope = Math.min(
      4.0,
      Math.sqrt(Math.max(0, 1 - dir.y * dir.y)) / Math.max(dir.y, 0.15),
    )

    let bestFocusSlack = Infinity

    for (let i = 0; i < CASCADES; i++) {
      const light = this.cascadeLights[i]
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

      // NO per-cascade offset along the view vector beyond the slice sphere's
      // own centre: an offset moves the box out from under the depth band the
      // shader selects it for. A tighter cascade comes from a shorter ladder.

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
        // Ortho depth is linear and the map is a native 24-bit DepthTexture, so
        // this range is bias sanity, not precision: `shadow.bias` is normalised
        // depth and is divided by it below.
        c.near = 1
        c.far = far
        c.updateProjectionMatrix()
      }

      // Acne scales with the world size of a texel, so the normal offset has to
      // — but only up to where it slides contact shadows off their patches.
      // Past MAX_NORMAL_BIAS the depth bias carries it.
      light.shadow.normalBias = Math.min(
        MAX_NORMAL_BIAS,
        Math.max(0.006, texel),
      )
      // Depth bias as a WORLD offset, then converted into this cascade's own
      // normalised depth — `shadow.bias` is added to a [0,1] coordinate, so the
      // same literal means 3 cm in one cascade and 50 cm in another.
      const worldBias = (light.shadow.radius + 0.5) * texel * slope + 0.006
      light.shadow.bias = -worldBias / (far - c.near)

      if (this._camera) {
        // Test the focus against the cascade's actual ORTHO BOX, not the slice
        // sphere — the box spans `back +- radius` along the light axis, so a
        // sphere test reports a miss for a subject inside the frustum.
        _tmpFocus.subVectors(this._focus, _centre)
        const slack = Math.max(
          Math.abs(_tmpFocus.dot(_right)) - radius,
          Math.abs(_tmpFocus.dot(_up)) - radius,
          Math.abs(_tmpFocus.dot(_fwd)) - radius,
        )
        if (slack < bestFocusSlack) bestFocusSlack = slack
      }
    }

    // Debug assert: the shadow focus must lie INSIDE some cascade's box, or the
    // subject is shadowed by nothing. (A cascade is not CENTRED on the focus.)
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
    const k = s.uniforms.uIntensity.value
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
    aerialUniforms.params[3] = 1
    // Read-back for the harness: proves the shared uniform array this file writes is the one the materials sample.
    this.aerialApplied = aerialUniforms.params[0]
  }

  setEnvironmentIntensity(v: number): void {
    this.environmentIntensity = v
    this.scene.environmentIntensity = v
  }

  /**
   * Weather's handle on the sky's share of the illuminance: a RATIO against the
   * calibrated baseline, which is what `weather.js`'s per-preset `envScale`
   * numbers (0.96 dry-ish .. 1.22 storm) have always meant. Use this rather
   * than `setEnvironmentIntensity`, which takes an absolute.
   */
  setEnvironmentScale(k: number): void {
    this.setEnvironmentIntensity(this.baseEnvironmentIntensity * k)
  }

  dispose(): void {
    if (this.envRT) this.envRT.dispose()
    for (const m of [this.envGround, this.envBand]) {
      if (!m) continue
      m.geometry.dispose()
      m.material.dispose()
    }
    this.pmrem.dispose()
  }
}
