/** Weather: water depth, grip, rain, spray, mist and the visor film. */
import * as THREE from 'three'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { makeRng, hashSeed, type Rng } from 'tinker-share/textures/share/noise'
import {
  DECK_FRAG,
  DECK_VERT,
  MIST_FRAG,
  MIST_VERT,
  RAIN_FRAG,
  RAIN_VERT,
  SPRAY_FRAG,
  SPRAY_VERT,
  VISOR_FRAG,
  VISOR_VERT,
  WET_BODY,
  WET_DECL,
} from './weatherShaders'

interface WeatherSky {
  uniforms: { uIntensity: { value: number } }
  windSpeed: number
  sunDirection: THREE.Vector3
  setClouds(opts: {
    coverage?: number
    density?: number
    base?: number
    thickness?: number
  }): unknown
  sunIntensity(): number
  averageLuminance(): number
  skyColour(target?: THREE.Color): THREE.Color
  sunColour(target?: THREE.Color): THREE.Color
}

interface WeatherLighting {
  sun: { intensity: number }
  envScene?: THREE.Scene | null
  exposureBias: number
  aerialStrength: number
  aerialHeightScale: number
  syncToSky(): unknown
  setEnvironmentScale(k: number): unknown
  refreshEnvironment(): unknown
}

interface WeatherCircuitSample {
  position: THREE.Vector3
  racing: number
}

interface WeatherCircuit {
  readonly samples: readonly WeatherCircuitSample[]
  readonly halfWidth: number
  readonly step: number
  readonly length: number
  readonly brakeProfile?: ArrayLike<number> | null
  pointAt(
    s: number,
    lateral?: number,
    lift?: number,
    out?: THREE.Vector3,
  ): THREE.Vector3
  sampleIndex(s: number): number
  wrapS(s: number): number
}

interface WeatherRig {
  mode?: string
}

interface WeatherParticles {
  setWetness?(w: number): unknown
  spray?: {
    material?: {
      uniforms?: {
        uOpacity?: { value: number }
      }
    } | null
  } | null
}

interface WeatherCarMaterial {
  setWetness?(w: number): unknown
  setRainLight?(on: boolean): unknown
}

interface WeatherTrackMaterial extends THREE.Material {
  envMapIntensity: number
}

interface WeatherCamera {
  position: THREE.Vector3
  aspect?: number
  matrixWorldInverse: THREE.Matrix4
}

interface WeatherVehicle {
  speed: number
  trackS: number
  trackLateral: number
  yaw: number
  position: THREE.Vector3
}

interface WeatherCar {
  vehicle: WeatherVehicle
}

interface WeatherStateParams {
  label: string
  wetness: number
  rain: number
  windSpeed: number
  cloudCoverage: number
  cloudDensity: number
  cloudBase: number
  cloudThickness: number
  deck: number
  deckLum: number
  deckBreak: number
  skyDim: number
  sunScale: number
  envScale: number
  fogScale: number
  mist: number
  ev: number
  lineSwept: number
}

type WeatherStateName =
  'dry' | 'lightCloud' | 'overcast' | 'lightRain' | 'heavyRain' | 'drying'

interface WeatherConditions {
  label: string
  state: WeatherStateName
  wetness: number
  rain: number
  surfaceWater: number
  lineWater: number
  windSpeed: number
  drying: boolean
}

interface WeatherSurfaceProbe {
  water: number
  aquaplane: number
  grip: number
  drag: number
}

interface WeatherSetStateOptions {
  immediate?: boolean
  transition?: number
}

interface RegistryMaterial {
  isMaterial?: boolean
  color?: THREE.Color | null
  roughness?: number
  envMapIntensity?: number
}

interface SecondarySurface {
  mat: RegistryMaterial
  darken: number
  rough: number
  colour0: THREE.Color | null
  rough0: number
  env0: number
}

interface TrackUniforms {
  uWetMap: { value: THREE.DataTexture | null }
  uWetMapXform: { value: THREE.Vector4 }
  uWetGlobal: { value: number }
  uWetTime: { value: number }
  uWetRain: { value: number }
  uWetWind: { value: THREE.Vector2 }
  uWetPuddle: { value: number }
}

interface SpraySpawnOptions {
  size: number
  grow: number
  life: number
  drag: number
  grav?: number
  alpha: number
  seed: number
  flat?: number
}

interface WeatherOptions {
  sky?: WeatherSky | null
  lighting?: WeatherLighting | null
  circuit?: WeatherCircuit | null
  scene?: THREE.Scene | null
  camera?: WeatherCamera | null
  rig?: WeatherRig | null
  particles?: WeatherParticles | null
  carMaterials?: readonly WeatherCarMaterial[]
  trackMaterial?: WeatherTrackMaterial | null
}

// -- States --

/**
 * Every field is a continuously interpolated target — there is no discrete switch
 * anywhere downstream, so a transition between any two states is valid.
 *
 *  wetness/rain 0..1 water and precipitation rate
 *  windSpeed    m/s at track level
 *  cloud*       the sky's cumulus/stratus deck
 *  skyDim       multiplier on sky.uIntensity — a thick deck is a dark sky
 *  sunScale     multiplier on the key light
 *  envScale     MULTIPLIER on lighting.baseEnvironmentIntensity — a ratio
 *  fogScale     multiplier on lighting.aerialStrength — SEE THE NOTE BELOW
 *  mist         0..1 ground mist banks + how ground-hugging the haze is
 *  ev           exposure trim in stops
 *  lineSwept    0..1 how established the drying line is when seeded immediately
 *
 * WHY THE WET STATES HAVE fogScale < 1
 *
 * `core/engine.js` already drives `scene.fog.density` from `weather.rain`:
 *
 *     density = 0.00030 + (1 - sunUp) * 0.00035 + rain * 0.0020
 *
 * so heavy rain multiplies the fog density by 7.7x on its own, and the aerial
 * perspective integral is `1 - exp(-air * density * aerialStrength)` — the two
 * numbers MULTIPLY. Leaving fogScale above 1 took the effective extinction to
 * 10.4x dry, measured as a track p05 of 0.35 and p50 of 0.53 at 150 m: the frame
 * lost every black. These values make the PRODUCT land at heavy rain ~3.6x the
 * dry extinction, light rain ~2.0x.
 */
export const WEATHER_STATES: Record<WeatherStateName, WeatherStateParams> = {
  dry: {
    label: 'DRY',
    wetness: 0.0,
    rain: 0.0,
    windSpeed: 3.5,
    cloudCoverage: 0.34,
    cloudDensity: 0.92,
    cloudBase: 1800,
    cloudThickness: 1450,
    deck: 0.0,
    deckLum: 0.36,
    deckBreak: 1.0,
    skyDim: 1.0,
    sunScale: 1.0,
    envScale: 1.0,
    fogScale: 1.0,
    mist: 0.0,
    ev: 0.0,
    lineSwept: 0.0,
  },
  lightCloud: {
    label: 'LIGHT CLOUD',
    wetness: 0.0,
    rain: 0.0,
    windSpeed: 5.0,
    cloudCoverage: 0.58,
    cloudDensity: 1.02,
    cloudBase: 1650,
    cloudThickness: 1650,
    deck: 0.3,
    deckLum: 0.32,
    deckBreak: 0.86,
    skyDim: 0.98,
    sunScale: 0.84,
    envScale: 1.0,
    fogScale: 1.05,
    mist: 0.04,
    ev: -0.03,
    lineSwept: 0.0,
  },
  overcast: {
    label: 'OVERCAST',
    wetness: 0.0,
    rain: 0.0,
    windSpeed: 6.5,
    cloudCoverage: 0.62,
    cloudDensity: 1.1,
    cloudBase: 1150,
    cloudThickness: 1800,
    deck: 0.97,
    deckLum: 0.25,
    deckBreak: 0.16,
    skyDim: 0.92,
    sunScale: 0.32,
    envScale: 1.12,
    fogScale: 1.1,
    mist: 0.12,
    ev: -0.04,
    lineSwept: 0.0,
  },
  lightRain: {
    label: 'LIGHT RAIN',
    wetness: 0.52,
    rain: 0.34,
    windSpeed: 8.0,
    cloudCoverage: 0.6,
    cloudDensity: 1.15,
    cloudBase: 980,
    cloudThickness: 1900,
    deck: 1.0,
    deckLum: 0.22,
    deckBreak: 0.05,
    skyDim: 0.88,
    sunScale: 0.22,
    envScale: 1.15,
    fogScale: 0.61,
    mist: 0.2,
    ev: -0.26,
    lineSwept: 0.6,
  },
  heavyRain: {
    label: 'HEAVY RAIN',
    wetness: 1.0,
    rain: 1.0,
    windSpeed: 10.0,
    cloudCoverage: 0.55,
    cloudDensity: 1.2,
    cloudBase: 780,
    cloudThickness: 2000,
    deck: 1.0,
    deckLum: 0.185,
    deckBreak: 0.0,
    skyDim: 0.82,
    sunScale: 0.15,
    envScale: 1.22,
    fogScale: 0.47,
    mist: 0.34,
    ev: -0.38,
    lineSwept: 0.34,
  },
  drying: {
    label: 'DRYING',
    wetness: 0.3,
    rain: 0.0,
    windSpeed: 7.0,
    cloudCoverage: 0.66,
    cloudDensity: 1.08,
    cloudBase: 1400,
    cloudThickness: 1750,
    deck: 0.62,
    deckLum: 0.29,
    deckBreak: 0.45,
    skyDim: 0.95,
    sunScale: 0.58,
    envScale: 0.96,
    fogScale: 1.08,
    mist: 0.1,
    ev: -0.45,
    lineSwept: 1.0,
  },
}

/** Legacy names from the first cut of this module; still honoured everywhere. */
const ALIASES: Record<string, WeatherStateName> = {
  cloudy: 'lightCloud',
  damp: 'drying',
  wet: 'lightRain',
  storm: 'heavyRain',
  rain: 'lightRain',
}

const resolveState = (name: string): WeatherStateName =>
  (WEATHER_STATES as Record<string, WeatherStateParams | undefined>)[name]
    ? (name as WeatherStateName)
    : (ALIASES[name] ?? 'dry')

// -- Tunables --

/** Lanes across the paved envelope in the water simulation. */
const LANES = 21
/** Lateral half-extent of the lane grid, in half-widths. */
const LANE_SPAN = 1.1
/** Target resolution of the published world map (per side). */
const MAP_MAX = 1024
/** Seconds between GPU publishes of the world map. */
const MAP_PERIOD = 1 / 4

const MAX_RAIN = 16000
const MAX_SPRAY = 18000
const MIST_BANKS = 72

// Module-level scratch — nothing in the per-frame path allocates.
const _v = new THREE.Vector3()
const _v2 = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _rgt = new THREE.Vector3()
const _col = new THREE.Color()
const _col2 = new THREE.Color()
const _prevCam = new THREE.Vector3()

// -- Shared GLSL --

export class Weather {
  sky: WeatherSky | null
  lighting: WeatherLighting | null
  circuit: WeatherCircuit | null
  scene: THREE.Scene | null
  camera: WeatherCamera | null
  rig: WeatherRig | null
  particles: WeatherParticles | null
  carMaterials: readonly WeatherCarMaterial[]
  trackMaterial: WeatherTrackMaterial | null

  rng: Rng
  time: number
  enabled: boolean
  state: WeatherStateName
  params: WeatherStateParams
  target: WeatherStateParams
  transition: number
  wetness: number
  rain: number
  windAngle: number
  wind: THREE.Vector3
  surfaceWater: number
  lineWater: number

  _skyIntensity0: number
  _aerialStrength0: number
  _aerialHeight0: number
  _skyWind0: number
  _exposureBias0: number
  _trackEnv0: number

  _camVel: THREE.Vector3
  _camPrev: THREE.Vector3
  _camPrimed: boolean
  _mapAge: number
  _sprayCarry: Map<WeatherCar, number>

  deckMaterial!: THREE.ShaderMaterial
  deckMesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial> | null = null
  deckEnvMesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial> | null = null

  n!: number
  lanes!: number
  water!: Float32Array
  basin!: Float32Array
  usage!: Float32Array
  rubber!: Float32Array
  lineDist!: Float32Array
  laneOffset!: Float32Array
  dryness!: Float32Array
  lineUsage!: Float32Array
  _texData!: Uint8Array
  trackWetnessTexture!: THREE.DataTexture
  laneStep!: number
  nodeHeight!: Float32Array
  brakeWeight!: Float32Array

  wetMapTexture: THREE.DataTexture | null = null
  mapSize!: number
  mapOrigin: THREE.Vector2 | null = null
  mapExtent!: number
  mapCell!: number
  _mapData!: Uint8Array
  _cellSample!: Int32Array
  _cellLane!: Float32Array
  _liveCells!: Int32Array

  trackUniforms: TrackUniforms | null = null
  secondary: SecondarySurface[] = []

  rainMaterial!: THREE.ShaderMaterial
  rainMesh: THREE.Mesh<
    THREE.InstancedBufferGeometry,
    THREE.ShaderMaterial
  > | null = null

  sprayMaterial!: THREE.ShaderMaterial
  sprayMesh: THREE.Mesh<
    THREE.InstancedBufferGeometry,
    THREE.ShaderMaterial
  > | null = null
  _sprayPos!: Float32Array
  _sprayData!: Float32Array
  _sprayVel!: Float32Array
  _sprayLife!: Float32Array
  _sprayMax!: Float32Array
  _sprayGrow!: Float32Array
  _spraySize0!: Float32Array
  _sprayDrag!: Float32Array
  _sprayGrav!: Float32Array
  _sprayAlpha0!: Float32Array
  _sprayCursor!: number
  _sprayLive!: number
  _sprayPosAttr!: THREE.InstancedBufferAttribute
  _sprayDataAttr!: THREE.InstancedBufferAttribute

  mistMaterial!: THREE.ShaderMaterial
  mistMesh: THREE.Mesh<
    THREE.InstancedBufferGeometry,
    THREE.ShaderMaterial
  > | null = null

  visorMaterial!: THREE.ShaderMaterial
  visorMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null = null
  _visorAmount: number | undefined
  _rainLightOn: boolean | undefined
  _sampleViewAge: number | undefined

  constructor({
    sky = null,
    lighting = null,
    circuit = null,
    scene = null,
    camera = null,
    rig = null,
    particles = null,
    carMaterials = [],
    trackMaterial = null,
  }: WeatherOptions = {}) {
    this.sky = sky
    this.lighting = lighting
    this.circuit = circuit
    this.scene = scene
    this.camera = camera
    this.rig = rig
    this.particles = particles
    this.carMaterials = carMaterials
    this.trackMaterial = trackMaterial

    this.rng = makeRng(hashSeed('weather'))
    this.time = 0
    this.enabled = true

    this.state = 'dry'
    /** Live, continuously interpolated parameter set. */
    this.params = { ...WEATHER_STATES.dry }
    this.target = { ...WEATHER_STATES.dry }
    this.transition = 14 // seconds for a full state change

    this.wetness = 0 // sky-side: how wet the weather is making it
    this.rain = 0
    this.windAngle = 0.65
    this.wind = new THREE.Vector3(Math.sin(0.65), 0, Math.cos(0.65))

    /** Mean film depth over the racing surface — what the HUD and FX read. */
    this.surfaceWater = 0
    /** Mean film depth ON the racing line — this is what "drying line" means. */
    this.lineWater = 0

    this._skyIntensity0 = sky ? sky.uniforms.uIntensity.value : 0.21
    this._aerialStrength0 = lighting ? lighting.aerialStrength : 0.9
    this._aerialHeight0 = lighting ? lighting.aerialHeightScale : 850
    this._skyWind0 = sky ? sky.windSpeed : 9
    this._exposureBias0 = lighting ? lighting.exposureBias : 4.85
    this._trackEnv0 = trackMaterial ? trackMaterial.envMapIntensity : 0.8

    this._camVel = new THREE.Vector3()
    this._camPrev = new THREE.Vector3()
    this._camPrimed = false
    this._mapAge = 1e9
    this._sprayCarry = new Map()

    this._buildDeck()
    this._buildWaterField()
    this._buildWorldMap()
    this._patchTrackMaterial()
    this._collectSecondarySurfaces()
    this._buildRain()
    this._buildSpray()
    this._buildMist()
    this._buildVisor()

    this.setState('dry', { immediate: true })
  }

  // -- Water field --

  /**
   * Simulation grid in track space: `n` arc-length samples x `LANES` lanes.
   *
   * `basin` measures how much of a local minimum the ROAD MESH is there — the
   * discrete Laplacian of the surface height plus a penalty for slope — then
   * normalises against the circuit's own distribution so the result is
   * scale-free. A crowned straight scores ~0 everywhere; a compression or an
   * off-camber exit scores high, and that is where the puddles end up.
   */
  _buildWaterField(): void {
    const c = this.circuit
    const n = c ? c.samples.length : 256
    this.n = n
    this.lanes = LANES

    this.water = new Float32Array(n * LANES)
    this.basin = new Float32Array(n * LANES)
    this.usage = new Float32Array(n * LANES)
    /**
     * Rubber laid down by traffic, integrated with a ~2-minute time constant.
     * This is the SLOW half of the drying line: `usage` is this frame's traffic
     * and decays in a second, so on its own it can only make a line that
     * flickers. Rubber is cumulative, and a rubbered-in surface is polished and
     * non-porous, so water sheets off it instead of soaking into the aggregate
     * voids. It therefore lowers the node's CAPACITY, which makes the line dry
     * first and stay dry.
     */
    this.rubber = new Float32Array(n * LANES)
    /** Distance from the racing line in tyre-widths, per node. Static. */
    this.lineDist = new Float32Array(n * LANES)
    this.laneOffset = new Float32Array(LANES)

    // Legacy per-sample view (1 = bone dry) kept for the public API.
    this.dryness = new Float32Array(n).fill(1)
    this.lineUsage = new Float32Array(n)
    this._texData = new Uint8Array(n * 4).fill(255)
    this.trackWetnessTexture = new THREE.DataTexture(
      this._texData,
      n,
      1,
      THREE.RGBAFormat,
    )
    this.trackWetnessTexture.wrapS = THREE.RepeatWrapping
    this.trackWetnessTexture.needsUpdate = true

    if (!c) return

    const hw = c.halfWidth
    for (let j = 0; j < LANES; j++) {
      this.laneOffset[j] = (-1 + (2 * j) / (LANES - 1)) * hw * LANE_SPAN
    }
    this.laneStep =
      (this.laneOffset[LANES - 1] - this.laneOffset[0]) / (LANES - 1)

    // -- surface height at every node --
    const h = new Float32Array(n * LANES)
    const p = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const s = i * c.step
      for (let j = 0; j < LANES; j++) {
        c.pointAt(s, this.laneOffset[j], 0, p)
        h[i * LANES + j] = p.y
      }
    }
    this.nodeHeight = h

    // -- basin score --
    const ds = c.step
    const dl = Math.abs(this.laneStep) || 1
    const raw = new Float32Array(n * LANES)
    for (let i = 0; i < n; i++) {
      const im = (i - 1 + n) % n,
        ip = (i + 1) % n
      for (let j = 0; j < LANES; j++) {
        const jm = Math.max(0, j - 1),
          jp = Math.min(LANES - 1, j + 1)
        const y = h[i * LANES + j]
        const yS = (h[im * LANES + j] + h[ip * LANES + j]) * 0.5
        const yL = (h[i * LANES + jm] + h[i * LANES + jp]) * 0.5
        // Concavity: positive when the node sits below its neighbours.
        const concav = Math.max(0, (yS + yL) * 0.5 - y)
        const gS = (h[ip * LANES + j] - h[im * LANES + j]) / (2 * ds)
        const gL = (h[i * LANES + jp] - h[i * LANES + jm]) / (2 * dl)
        const slope = Math.hypot(gS, gL)
        // Water also runs to the low side of the crown and sits against the
        // verge, so the outer lanes get a standing bonus that decays inward.
        const edge = Math.abs(this.laneOffset[j]) / (hw * LANE_SPAN)
        raw[i * LANES + j] =
          concav * 260 +
          Math.max(0, 1 - slope / 0.03) * 0.55 +
          smoothstep(0.62, 1.0, edge) * 0.45
      }
    }

    // Normalise against the circuit's own distribution (85th percentile) so the
    // amount of puddling does not depend on how hilly this particular track is.
    const sorted = Float32Array.from(raw).sort()
    const p85 = sorted[Math.floor(sorted.length * 0.85)] || 1
    const p35 = sorted[Math.floor(sorted.length * 0.35)] || 0
    const span = Math.max(1e-4, p85 - p35)
    for (let k = 0; k < raw.length; k++) {
      this.basin[k] = clamp((raw[k] - p35) / span, 0, 1)
    }
    // Smooth along arc length: puddles are metres long, not one sample wide.
    const tmp = Float32Array.from(this.basin)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        const im = (i - 1 + n) % n,
          ip = (i + 1) % n
        for (let j = 0; j < LANES; j++) {
          const jm = Math.max(0, j - 1),
            jp = Math.min(LANES - 1, j + 1)
          tmp[i * LANES + j] =
            (this.basin[i * LANES + j] * 2 +
              this.basin[im * LANES + j] +
              this.basin[ip * LANES + j] +
              this.basin[i * LANES + jm] +
              this.basin[i * LANES + jp]) /
            6
        }
      }
      this.basin.set(tmp)
    }

    // -- braking / rubber weight --
    this.brakeWeight = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const b = c.brakeProfile ? c.brakeProfile[i] : 0
      this.brakeWeight[i] = clamp(b, 0, 1)
    }

    // -- distance from the racing line, in tyre-widths --
    // A single-seater's front track is 1.60 m and the tyre is 0.36 m wide, so
    // "one car on the line" wets a band about 2 m across. Measuring in those
    // units keeps the drying line the right physical width on any circuit.
    for (let i = 0; i < n; i++) {
      const racing = c.samples[i].racing
      for (let j = 0; j < LANES; j++) {
        this.lineDist[i * LANES + j] =
          Math.abs(this.laneOffset[j] - racing) / 1.95
      }
    }
  }

  /**
   * How deep water can stand at a node, before the weather's own ceiling. Basins
   * hold water; a rubbered-in, polished racing line does not.
   */
  _capacityAt(k: number): number {
    const rubbered = 1 - 0.62 * smoothstep(0.05, 0.85, this.rubber[k])
    return (0.34 + 0.66 * this.basin[k]) * rubbered
  }

  // -- World-projected wetness map --

  /**
   * The bridge from track space to the shader. Built once: a world-XZ grid
   * covering the circuit, with every cell that lies on the paved envelope tagged
   * with the (sample, lane) it came from.
   */
  _buildWorldMap(): void {
    const c = this.circuit
    if (!c) {
      this.wetMapTexture = null
      return
    }

    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity
    for (const s of c.samples) {
      if (s.position.x < minX) minX = s.position.x
      if (s.position.x > maxX) maxX = s.position.x
      if (s.position.z < minZ) minZ = s.position.z
      if (s.position.z > maxZ) maxZ = s.position.z
    }
    const pad = c.halfWidth * LANE_SPAN + 6
    minX -= pad
    maxX += pad
    minZ -= pad
    maxZ += pad
    const extent = Math.max(maxX - minX, maxZ - minZ)

    const size = MAP_MAX
    this.mapSize = size
    this.mapOrigin = new THREE.Vector2(minX, minZ)
    this.mapExtent = extent
    this.mapCell = extent / size

    this._mapData = new Uint8Array(size * size * 4)
    this.wetMapTexture = new THREE.DataTexture(
      this._mapData,
      size,
      size,
      THREE.RGBAFormat,
    )
    this.wetMapTexture.wrapS = this.wetMapTexture.wrapT =
      THREE.ClampToEdgeWrapping
    this.wetMapTexture.minFilter = THREE.LinearFilter
    this.wetMapTexture.magFilter = THREE.LinearFilter
    this.wetMapTexture.generateMipmaps = false
    this.wetMapTexture.needsUpdate = true

    // -- splat the road into the grid --
    const cell = this.mapCell
    const cellSample = new Int32Array(size * size).fill(-1)
    const cellLane = new Float32Array(size * size)
    const p = new THREE.Vector3()

    const sStep = Math.min(c.step, cell * 0.55)
    const halfSpan = c.halfWidth * LANE_SPAN
    const latStep = Math.min(cell * 0.5, 0.55)
    const latCount = Math.ceil((halfSpan * 2) / latStep) + 1
    const live: number[] = []

    for (let s = 0; s < c.length; s += sStep) {
      const si = c.sampleIndex(s)
      for (let t = 0; t < latCount; t++) {
        const lat = -halfSpan + t * latStep
        c.pointAt(s, lat, 0, p)
        const gx = Math.floor((p.x - minX) / cell)
        const gz = Math.floor((p.z - minZ) / cell)
        if (gx < 0 || gz < 0 || gx >= size || gz >= size) continue
        const idx = gz * size + gx
        if (cellSample[idx] === -1) live.push(idx)
        cellSample[idx] = si
        // Lane coordinate as a float so the gather can interpolate.
        cellLane[idx] = clamp(
          (lat - this.laneOffset[0]) / this.laneStep,
          0,
          LANES - 1.001,
        )
      }
    }

    this._cellSample = cellSample
    this._cellLane = cellLane
    this._liveCells = Int32Array.from(live)

    // Static channels: basin (G), braking/rubber (B), mask (A). A cell that was
    // never splatted stays fully zero, so the shader's `mask` kills it.
    for (let q = 0; q < this._liveCells.length; q++) {
      const idx = this._liveCells[q]
      const i = cellSample[idx]
      const lf = cellLane[idx]
      const j0 = Math.floor(lf),
        j1 = Math.min(LANES - 1, j0 + 1),
        f = lf - j0
      const basin = lerp(
        this.basin[i * LANES + j0],
        this.basin[i * LANES + j1],
        f,
      )
      const o = idx * 4
      this._mapData[o + 1] = Math.round(basin * 255)
      this._mapData[o + 2] = Math.round(this.brakeWeight[i] * 255)
      this._mapData[o + 3] = 255
    }
    this.wetMapTexture.needsUpdate = true
  }

  /** Gather the live water field into the published map. */
  _publishWorldMap(): void {
    if (!this.wetMapTexture) return
    const data = this._mapData
    const cells = this._liveCells
    const cs = this._cellSample,
      cl = this._cellLane
    const w = this.water,
      rb = this.rubber,
      bw = this.brakeWeight
    for (let q = 0; q < cells.length; q++) {
      const idx = cells[q]
      const i = cs[idx]
      const lf = cl[idx]
      const j0 = lf | 0,
        j1 = j0 + 1 < LANES ? j0 + 1 : j0,
        f = lf - j0
      const v = w[i * LANES + j0] * (1 - f) + w[i * LANES + j1] * f
      data[idx * 4] = v > 1 ? 255 : (v * 255) | 0
      // B is the DARKENING channel: braking zones and the rubbered-in line are the
      // same phenomenon as far as the shader is concerned.
      const r = rb[i * LANES + j0] * (1 - f) + rb[i * LANES + j1] * f
      const d = bw[i] * 0.8 + r * 0.6
      data[idx * 4 + 2] = d > 1 ? 255 : (d * 255) | 0
    }
    this.wetMapTexture.needsUpdate = true
  }

  // -- Materials --

  _patchTrackMaterial(): void {
    this.trackUniforms = {
      uWetMap: { value: this.wetMapTexture },
      uWetMapXform: { value: new THREE.Vector4(0, 0, 1, 0) },
      uWetGlobal: { value: 0 },
      uWetTime: { value: 0 },
      uWetRain: { value: 0 },
      uWetWind: { value: new THREE.Vector2() },
      uWetPuddle: { value: 0 },
    }
    if (this.mapOrigin) {
      this.trackUniforms.uWetMapXform.value.set(
        this.mapOrigin.x,
        this.mapOrigin.y,
        1 / this.mapExtent,
        0,
      )
    }

    const mat = this.trackMaterial
    if (!mat || !this.wetMapTexture) return

    const prev = mat.onBeforeCompile
    const uniforms = this.trackUniforms

    mat.onBeforeCompile = function (
      this: WeatherTrackMaterial,
      shader: THREE.WebGLProgramParametersWithUniforms,
      renderer: THREE.WebGLRenderer,
    ) {
      if (prev) prev.call(this, shader, renderer)
      Object.assign(shader.uniforms, uniforms)

      // The circuit's own patch has already rewritten `void main() {` with its
      // helper block; there is still exactly one occurrence, so declaring in front
      // of it is safe.
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        `${WET_DECL}\nvoid main() {`,
      )

      // Guard: the wet body writes `apexNrmTexel`, which only exists because
      // circuit.js declares it. If that goes away, leave the normal alone.
      const body = shader.fragmentShader.includes('apexNrmTexel')
        ? WET_BODY
        : WET_BODY.replace(/apexNrmTexel[^\n]*\n/g, '')

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>\n${body}`,
      )
    }
    mat.customProgramCacheKey = () => 'apex-track-asphalt-wet'
    mat.needsUpdate = true
  }

  /**
   * Kerbs, painted lines, run-off, pit lane and concrete get a cheap uniform
   * wetness (no map, no puddles) — a dry kerb next to a soaking road is the most
   * obvious tell that the wet look is a shader trick rather than weather.
   */
  _collectSecondarySurfaces(): void {
    this.secondary = []
    const reg = this._registry()
    if (!reg) return
    const wanted: [string, number, number][] = [
      ['mat:track/kerb', 0.34, 0.16],
      ['mat:track/sausage', 0.34, 0.16],
      ['mat:track/negativekerb', 0.34, 0.16],
      ['mat:track/line', 0.4, 0.14],
      ['mat:track/startline', 0.4, 0.14],
      ['mat:track/gridbox', 0.4, 0.14],
      ['mat:env/runoff', 0.3, 0.18],
      ['mat:env/pitlane', 0.3, 0.16],
      ['mat:env/pitline', 0.36, 0.16],
      ['mat:env/grass', 0.55, 0.55],
      // Large paved areas that read as part of the circuit and were being left bone
      // dry next to a soaking road. (`mat:env/concrete` used to be in this list and
      // does not exist; the registry keys below were all verified present.)
      ['mat:env/serviceRoad', 0.32, 0.18],
      ['mat:env/verge', 0.42, 0.3],
      ['mat:env/pitbox', 0.34, 0.18],
      ['mat:env/pitwall', 0.44, 0.3],
      ['mat:env/garage', 0.52, 0.4],
      // Barriers and tyre walls go dark and glossy in the rain, and they sit
      // directly behind every car in a trackside shot.
      ['mat:env/armco', 0.58, 0.34],
      ['mat:env/tecproMat', 0.62, 0.38],
      ['mat:env/tyrewall', 0.6, 0.44],
      ['mat:env/tyrebeltMat', 0.6, 0.44],
    ]
    for (const [key, darken, rough] of wanted) {
      const m = reg.get(key) as RegistryMaterial | undefined
      if (!m || !m.isMaterial) continue
      this.secondary.push({
        mat: m,
        darken,
        rough,
        colour0: m.color ? m.color.clone() : null,
        rough0: m.roughness ?? 1,
        env0: m.envMapIntensity ?? 1,
      })
    }
  }

  _registry(): Map<string, unknown> {
    return assets.items
  }

  // -- Overcast deck --

  _buildDeck(): void {
    if (!this.scene) return
    this.deckMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uColour: { value: new THREE.Color(0.3, 0.31, 0.335) },
        uAmount: { value: 0 },
        uBase: { value: 1100 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uDrift: { value: new THREE.Vector2() },
        uBreak: { value: 0 },
      },
      vertexShader: DECK_VERT,
      fragmentShader: DECK_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fog: false,
    })
    const geo = new THREE.BoxGeometry(2, 2, 2)
    this.deckMesh = new THREE.Mesh(geo, this.deckMaterial)
    this.deckMesh.frustumCulled = false
    // Immediately after the sky (-1000) and before all world geometry.
    this.deckMesh.renderOrder = -999
    this.deckMesh.visible = false
    this.deckMesh.name = 'OvercastDeck'
    this.scene.add(this.deckMesh)

    // The IBL has to see the ceiling, or the world stays lit by a blue sky that is
    // no longer there. Same material, same uniforms — they cannot drift apart.
    if (this.lighting?.envScene) {
      this.deckEnvMesh = new THREE.Mesh(geo, this.deckMaterial)
      this.deckEnvMesh.frustumCulled = false
      this.deckEnvMesh.renderOrder = -999
      this.deckEnvMesh.name = 'OvercastDeckEnv'
      this.lighting.envScene.add(this.deckEnvMesh)
    }
  }

  _updateDeck(): void {
    if (!this.deckMesh) return
    const p = this.params
    const amount = clamp(p.deck ?? 0, 0, 1)
    this.deckMesh.visible = amount > 0.005
    if (this.deckEnvMesh) this.deckEnvMesh.visible = this.deckMesh.visible
    if (!this.deckMesh.visible) return
    const u = this.deckMaterial.uniforms
    u.uAmount.value = amount
    u.uBase.value = p.cloudBase
    u.uBreak.value = clamp(p.deckBreak ?? 0, 0, 1)
    u.uDrift.value.set(
      this.wind.x * this.time * 0.0016,
      this.wind.z * this.time * 0.0016,
    )
    if (this.sky) u.uSunDir.value.copy(this.sky.sunDirection)
    // Absolute radiance. `deckLum` is authored against the same scale the sky emits:
    // the clear zenith sits near 0.19, so 0.34 reads as a bright overcast ceiling
    // without ever approaching the 1.25 bloom threshold.
    const lum = p.deckLum ?? 0.34
    u.uColour.value.setRGB(
      lum * 0.98,
      lum * 1.0,
      lum * 1.06,
      THREE.LinearSRGBColorSpace,
    )
  }

  // -- Rain --

  _buildRain(): void {
    if (!this.scene) return
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute(
      'aCorner',
      new THREE.BufferAttribute(
        new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]),
        2,
      ),
    )
    geo.setIndex([0, 1, 2, 0, 2, 3])

    const seeds = new Float32Array(MAX_RAIN)
    const shells = new Float32Array(MAX_RAIN)
    for (let i = 0; i < MAX_RAIN; i++) {
      seeds[i] = 1 + this.rng() * 8191
      // Weight the shells so the far curtain has the most drops: that is where
      // the screen area is.
      const r = this.rng()
      shells[i] = r < 0.26 ? 0 : r < 0.6 ? 1 : 2
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    geo.setAttribute('aShell', new THREE.InstancedBufferAttribute(shells, 1))
    geo.instanceCount = MAX_RAIN
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)

    this.rainMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uCamPos: { value: new THREE.Vector3() },
        uCamVel: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uFall: { value: 8.2 },
        uShutter: { value: 0.02 },
        uMaxStreak: { value: 0.85 },
        uAspect: { value: 16 / 9 },
        uWidthPx: { value: 0.01 },
        uShellSize: { value: new THREE.Vector3(24, 70, 190) },
        uBoxHeight: { value: 34 },
        uDensity: { value: 0 },
        uColour: { value: new THREE.Color(0.42, 0.47, 0.55) },
        uOpacity: { value: 0 },
      },
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    })

    this.rainMesh = new THREE.Mesh(geo, this.rainMaterial)
    this.rainMesh.frustumCulled = false
    this.rainMesh.renderOrder = 30
    this.rainMesh.visible = false
    this.rainMesh.name = 'Rain'
    this.scene.add(this.rainMesh)
  }

  // -- Spray --

  _buildSpray(): void {
    if (!this.scene) return
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute(
      'aCorner',
      new THREE.BufferAttribute(
        new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
        2,
      ),
    )
    geo.setIndex([0, 1, 2, 0, 2, 3])

    this._sprayPos = new Float32Array(MAX_SPRAY * 3)
    this._sprayData = new Float32Array(MAX_SPRAY * 4)
    this._sprayVel = new Float32Array(MAX_SPRAY * 3)
    this._sprayLife = new Float32Array(MAX_SPRAY)
    this._sprayMax = new Float32Array(MAX_SPRAY)
    this._sprayGrow = new Float32Array(MAX_SPRAY)
    this._spraySize0 = new Float32Array(MAX_SPRAY)
    this._sprayDrag = new Float32Array(MAX_SPRAY)
    /**
     * Per-particle gravity, m/s^2. This is not a cheat, it is the whole difference
     * between the two things a rooster tail is made of. A 1 mm droplet has a
     * terminal velocity of ~4 m/s and behaves ballistically; a 50 um droplet has a
     * terminal velocity of ~0.1 m/s and is simply carried by the air. Integrating
     * both at 7.6 m/s^2 (as this did) pins the fine veil to the tarmac inside a
     * tenth of a second, so the plume can never rise above the gearbox.
     */
    this._sprayGrav = new Float32Array(MAX_SPRAY)
    this._sprayAlpha0 = new Float32Array(MAX_SPRAY)
    this._sprayCursor = 0
    this._sprayLive = 0

    this._sprayPosAttr = new THREE.InstancedBufferAttribute(this._sprayPos, 3)
    this._sprayDataAttr = new THREE.InstancedBufferAttribute(this._sprayData, 4)
    this._sprayPosAttr.setUsage(THREE.DynamicDrawUsage)
    this._sprayDataAttr.setUsage(THREE.DynamicDrawUsage)
    geo.setAttribute('aPos', this._sprayPosAttr)
    geo.setAttribute('aData', this._sprayDataAttr)
    geo.instanceCount = 0
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)

    this.sprayMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uSunColour: { value: new THREE.Color(0.9, 0.92, 0.96) },
        uSkyColour: { value: new THREE.Color(0.16, 0.18, 0.22) },
        uSunDirView: { value: new THREE.Vector3(0, 1, 0) },
        uOpacity: { value: 1 },
        uPixelClamp: { value: 1 },
      },
      vertexShader: SPRAY_VERT,
      fragmentShader: SPRAY_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    })

    this.sprayMesh = new THREE.Mesh(geo, this.sprayMaterial)
    this.sprayMesh.frustumCulled = false
    this.sprayMesh.renderOrder = 29
    this.sprayMesh.name = 'Spray'
    this.sprayMesh.visible = false
    this.scene.add(this.sprayMesh)
  }

  _spawnSpray(
    px: number,
    py: number,
    pz: number,
    vx: number,
    vy: number,
    vz: number,
    o: SpraySpawnOptions,
  ): void {
    const i = this._sprayCursor
    this._sprayCursor = (i + 1) % MAX_SPRAY
    const p3 = i * 3,
      d4 = i * 4
    this._sprayPos[p3] = px
    this._sprayPos[p3 + 1] = py
    this._sprayPos[p3 + 2] = pz
    this._sprayVel[p3] = vx
    this._sprayVel[p3 + 1] = vy
    this._sprayVel[p3 + 2] = vz
    this._sprayLife[i] = o.life
    this._sprayMax[i] = o.life
    this._sprayGrow[i] = o.grow
    this._sprayDrag[i] = o.drag
    this._sprayGrav[i] = o.grav ?? 7.6
    this._sprayAlpha0[i] = o.alpha
    this._spraySize0[i] = o.size
    this._sprayData[d4] = o.size
    this._sprayData[d4 + 1] = 0
    this._sprayData[d4 + 2] = o.seed
    this._sprayData[d4 + 3] = o.flat ?? 0
  }

  _updateSpray(dt: number): void {
    const pos = this._sprayPos,
      vel = this._sprayVel,
      data = this._sprayData
    const life = this._sprayLife,
      maxL = this._sprayMax
    let live = 0
    for (let i = 0; i < MAX_SPRAY; i++) {
      if (life[i] <= 0) {
        data[i * 4] = 0
        data[i * 4 + 1] = 0
        continue
      }
      life[i] -= dt
      if (life[i] <= 0) {
        data[i * 4] = 0
        data[i * 4 + 1] = 0
        continue
      }
      const p3 = i * 3,
        d4 = i * 4
      const k = Math.exp(-this._sprayDrag[i] * dt)
      vel[p3] *= k
      vel[p3 + 2] *= k
      // Water, not smoke: it goes up because the tyre threw it and comes back down.
      // No buoyancy anywhere in this integrator — but the fine fraction falls at
      // its own terminal velocity, not at g (see _sprayGrav).
      vel[p3 + 1] = vel[p3 + 1] * k - this._sprayGrav[i] * dt
      // Wind pushes the plume downstream — a crosswind lays a rooster tail over.
      // The coupling is deliberately weak: at 0.55 a 12 m/s crosswind carried the
      // entire plume off the circuit in a second and a half.
      vel[p3] += this.wind.x * 0.13 * dt
      vel[p3 + 2] += this.wind.z * 0.13 * dt
      pos[p3] += vel[p3] * dt
      pos[p3 + 1] += vel[p3 + 1] * dt
      pos[p3 + 2] += vel[p3 + 2] * dt

      const t = 1 - life[i] / maxL[i]
      // SUB-LINEAR GROWTH. Linear growth (`size += grow*dt`) means a puff is at its
      // smallest exactly where the plume is densest — right behind the tyre — so
      // newly emitted sprites never overlap and the plume's root is a string of
      // separate dots. A turbulent puff expands like sqrt(t): most of its final size
      // in the first tenth of a second, then it coasts.
      const age = maxL[i] * t
      const s0 = this._spraySize0[i]
      const sz = s0 + this._sprayGrow[i] * Math.sqrt(age)
      data[d4] = sz
      /**
       * MASS CONSERVATION — the reason a train of cars was building an opaque
       * white wall across two thirds of a broadcast frame.
       *
       * The puff's radius triples over its lifetime while its alpha was held flat,
       * so its integrated optical mass grew about ninefold. A puff carries a fixed
       * amount of water, so its column density has to go as mass / area, i.e.
       * (r0/r)^2. The exponent here is 1.35 rather than 2 because a real wake keeps
       * feeding the puff for part of its life, and because pure 1/r^2 dilutes the
       * near plume faster than film shows.
       */
      const dilute = Math.pow(s0 / sz, 1.35)
      // Fade in fast, out slow: a plume has a hard leading edge and a long tail.
      data[d4 + 1] =
        this._sprayAlpha0[i] *
        dilute *
        smoothstep(0, 0.055, t) *
        (1 - smoothstep(0.55, 1.0, t))
      live++
    }
    this._sprayLive = live
    this.sprayMesh!.visible = live > 0
    this.sprayMesh!.geometry.instanceCount = live > 0 ? MAX_SPRAY : 0
    this._sprayPosAttr.needsUpdate = true
    this._sprayDataAttr.needsUpdate = true
  }

  /**
   * Emission. The rooster tail is not smoke: it is the water film picked up by the
   * contact patch, flung tangentially off the back of the tyre and then torn apart
   * by the wake. So the emission rate scales with (water depth x speed x tyre
   * width) and the ejection velocity with the wheel's surface speed.
   */
  _emitCarSpray(car: WeatherCar, dt: number): void {
    const v = car.vehicle
    const speed = v.speed
    if (speed < 6) return

    const water = this.waterDepthAt(v.trackS, v.trackLateral)
    const wet = clamp(water * 2.6, 0, 1)
    if (wet < 0.04) return

    let lod = 1
    if (this.camera) {
      const d = this.camera.position.distanceTo(v.position)
      if (d > 340) return
      // Hard LOD curve. A rooster tail is a fill-rate problem, not a particle
      // problem: the two or three cars actually filling the frame need an order of
      // magnitude more particles than the seventeen that do not.
      lod = d < 45 ? 1 : d < 110 ? 0.42 : d < 210 ? 0.18 : 0.075
    }
    /**
     * LOD COARSENS THE PLUME, IT DOES NOT SHRINK IT.
     *
     * Simply emitting a fifth of the particles for a distant car makes its
     * rooster tail a fifth as opaque, and a wide shot of the pack then shows twenty
     * cars with wisps. Integrated opacity goes as count x area, so trading count
     * for area holds the silhouette roughly constant and only gives up internal
     * detail. The exponent is 0.35 rather than a full 0.5 because twenty distant
     * cars' plumes OVERLAP, and an exactly opacity-neutral trade per car therefore
     * over-delivers badly for the pack.
     */
    const grain = Math.min(2.3, Math.pow(lod, -0.35))

    const yaw = v.yaw
    _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw))
    _rgt.set(Math.cos(yaw), 0, -Math.sin(yaw))

    const speed01 = clamp(speed / 78, 0, 1)
    let carry = this._sprayCarry.get(car) ?? 0
    const rate = wet * speed01 * 1500 * lod * dt
    carry += rate
    const budget = Math.floor(carry)
    this._sprayCarry.set(car, carry - budget)
    if (budget <= 0) return

    const rng = this.rng
    /**
     * NEAR-WAKE ENTRAINMENT — the single thing that decides whether a rooster tail
     * exists at all.
     *
     * The obvious model is that the contact patch throws water BACKWARDS, so the
     * droplets get a large negative world-frame velocity. Measured, that produces
     * no visible plume at racing speed: the car is doing 88 m/s, the spray -20, so
     * the car has left its own plume behind within a couple of frames. A probe of
     * the live buffer found 11153 particles alive and only 688 inside 10 m of a
     * chase camera 6.5 m behind the car — the plume existed, 60 metres back,
     * pointed at nobody.
     *
     * What actually happens is that the air in the first few metres behind a
     * closed-wheel wake is dragged along at 50-90% of the car's speed, and the
     * atomised water goes wherever that air goes. So the plume travels WITH the
     * car, decelerating under drag. `carry` is that entrainment fraction:
     * near-unity for the fine veil, lower for the heavy droplets.
     */
    const travel = speed * dt
    const spread = 1.2 + speed01 * 3.0

    for (let k = 0; k < budget; k++) {
      // THREE POPULATIONS, and they do different jobs.
      //   veil  (0-2/7) big, near-transparent, slow — the wall of grey that
      //         actually hides the car behind. This is the signature look.
      //   rear  (3-5/7) the rooster tail proper: thrown up and back off the rear
      //         contact patches, grows hard, this is the plume's shape.
      //   sheet (6/7)   the low, fast, fine spray torn off all four contact
      //         patches at road level.
      const roll = k % 7
      const veil = roll < 3
      const rear = roll >= 3 && roll < 6
      const side = k & 1 ? 1 : -1

      // Spread the burst along the metre-plus of track the car covered this
      // frame. Without this every particle in a frame spawns at one point and
      // the plume comes out as a string of beads at 250 km/h.
      const jitter = travel * (k / budget)
      const axleZ = veil
        ? -1.5 - rng() * 3.1
        : rear
          ? -1.98
          : roll === 6 && k & 2
            ? 1.62
            : -1.98
      const half = veil ? (rng() - 0.5) * 3.2 : (rear ? 0.84 : 0.76) * side

      _v.copy(v.position)
        .addScaledVector(_fwd, axleZ - jitter)
        .addScaledVector(_rgt, half + (rng() - 0.5) * 0.3)
      // The veil is a VOLUME, not a surface: it has to occupy the air the car
      // has just vacated, from the road up past the airbox, or the camera sees
      // over the top of it and the car never disappears.
      // The veil is born across the FULL HEIGHT of the wake, not on the road: an
      // F1 diffuser and rear wing generate a violent upwash that carries the
      // atomised fraction two or three metres up before it has travelled a car
      // length. Spawning it at ankle height and hoping it climbs does not work.
      _v.y += veil
        ? 0.12 + rng() * (1.3 + speed01 * 1.9)
        : rear
          ? 0.05 + rng() * 0.16
          : 0.02 + rng() * 0.07

      const up = veil
        ? 1.5 + rng() * 2.6 + speed01 * 1.6
        : rear
          ? 1.6 + rng() * 2.6 + speed01 * 2.6
          : 0.35 + rng() * 0.8
      const carry = veil
        ? 0.74 + rng() * 0.19
        : rear
          ? 0.5 + rng() * 0.26
          : 0.24 + rng() * 0.22
      _v2
        .copy(_fwd)
        .multiplyScalar(speed * carry)
        .addScaledVector(
          _rgt,
          side * (rear ? 1.0 + rng() * 2.0 : 0.4 + rng() * 1.1) +
            (rng() - 0.5) * spread,
        )
      _v2.y = up

      const big = rear && rng() < 0.5
      // Sizes are LARGER at birth than they used to be and the growth is now
      // sqrt-shaped (see `_updateSpray`), so adjacent sprites overlap from the
      // instant they are born instead of a third of a second later.
      const size =
        (veil
          ? 0.85 + rng() * 1.05
          : big
            ? 0.34 + rng() * 0.4
            : 0.14 + rng() * 0.2) * grain
      this._spawnSpray(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, {
        size,
        // grow is now metres per sqrt(second): the puff reaches size0 + grow
        // after one second and 70% of that after half a second.
        grow:
          (veil
            ? 1.3 + rng() * 1.3
            : big
              ? 1.0 + rng() * 0.95
              : 0.5 + rng() * 0.55) * grain,
        life: veil
          ? 1.05 + rng() * 1.15
          : (big ? 0.62 : 0.32) + rng() * (big ? 0.7 : 0.34),
        // Low drag on the veil so it keeps drifting back and stretches into a
        // wake instead of stalling into a vertical column above the gearbox —
        // which is exactly what the old 1.05-1.65 range produced.
        drag: veil
          ? 0.42 + rng() * 0.34
          : rear
            ? 1.05 + rng() * 0.75
            : 2.0 + rng() * 1.4,
        // Terminal velocity, expressed as the gravity that survives drag.
        grav: veil
          ? 0.55 + rng() * 0.75
          : big
            ? 4.6 + rng() * 2.0
            : 6.4 + rng() * 2.4,
        // Per-sprite opacity is deliberately low and the plume is built by
        // ACCUMULATION — that is what gives it a soft, deep interior instead
        // of a stack of visible discs. The sprite profile is a smooth
        // (1-r^2)^2 times a noise field averaging ~1.0, so these read almost
        // literally as peak coverage.
        // Read as peak coverage AT BIRTH; the dilution in `_updateSpray`
        // takes it down from here as the puff expands.
        alpha:
          (veil ? 0.098 : big ? 0.18 : 0.1) *
          (0.55 + wet * 0.85) *
          (0.55 + speed01 * 0.75),
        seed: rng(),
      })
    }

    // Flat splash crowns thrown sideways where the tyre displaces the film.
    const crowns = wet > 0.25 ? Math.floor(speed01 * 3.4 * lod + rng()) : 0
    for (let k = 0; k < crowns; k++) {
      const side = rng() < 0.5 ? 1 : -1
      const front = rng() < 0.42
      _v.copy(v.position)
        .addScaledVector(_fwd, (front ? 1.62 : -1.98) - travel * rng())
        .addScaledVector(_rgt, side * (front ? 0.78 : 0.86))
      _v.y += 0.02
      // Crowns are heavy water at the road: barely entrained, thrown sideways.
      _v2
        .copy(_rgt)
        .multiplyScalar(side * (3.4 + rng() * 5.0))
        .addScaledVector(_fwd, speed * 0.16)
      _v2.y = 0.9 + rng() * 1.5
      this._spawnSpray(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, {
        size: 0.14 + rng() * 0.18,
        grow: 1.35,
        life: 0.26 + rng() * 0.24,
        drag: 3.4,
        alpha: 0.115 * wet,
        seed: rng(),
        flat: 0.85,
      })
    }
  }

  // =========================================================================
  // Mist
  // =========================================================================

  _buildMist(): void {
    if (!this.scene || !this.circuit) return
    const c = this.circuit
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute(
      'aCorner',
      new THREE.BufferAttribute(
        new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
        2,
      ),
    )
    geo.setIndex([0, 1, 2, 0, 2, 3])

    const banks = new Float32Array(MIST_BANKS * 4)
    const param = new Float32Array(MIST_BANKS * 3)

    // Prefer the low-lying parts of the circuit: mist collects in dips.
    const order: number[] = []
    for (let i = 0; i < c.samples.length; i += 4) order.push(i)
    order.sort((a, b) => c.samples[a].position.y - c.samples[b].position.y)

    for (let b = 0; b < MIST_BANKS; b++) {
      // Two thirds in the lowest third of the circuit, the rest spread out.
      const pick =
        this.rng() < 0.66
          ? order[Math.floor(this.rng() * order.length * 0.34)]
          : order[Math.floor(this.rng() * order.length)]
      const s = pick * c.step
      const lat =
        (this.rng() < 0.5 ? -1 : 1) * (c.halfWidth + 40 + this.rng() * 110)
      const p = c.pointAt(s, lat, 0)
      banks[b * 4] = p.x
      banks[b * 4 + 1] = p.y + 0.5
      banks[b * 4 + 2] = p.z
      banks[b * 4 + 3] = 45 + this.rng() * 85 // half length
      param[b * 3] = 2.2 + this.rng() * 3.4 // half height
      param[b * 3 + 1] = this.rng()
      param[b * 3 + 2] = this.rng()
    }

    geo.setAttribute('aBank', new THREE.InstancedBufferAttribute(banks, 4))
    geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(param, 3))
    geo.instanceCount = MIST_BANKS
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)

    this.mistMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWindXZ: { value: new THREE.Vector3() },
        uColour: { value: new THREE.Color(0.22, 0.24, 0.27) },
        uOpacity: { value: 0 },
      },
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    })

    this.mistMesh = new THREE.Mesh(geo, this.mistMaterial)
    this.mistMesh.frustumCulled = false
    this.mistMesh.renderOrder = 26
    this.mistMesh.visible = false
    this.mistMesh.name = 'MistBanks'
    this.scene.add(this.mistMesh)
  }

  // =========================================================================
  // Visor
  // =========================================================================

  _buildVisor(): void {
    if (!this.scene) return
    const geo = new THREE.PlaneGeometry(2, 2)
    this.visorMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAmount: { value: 0 },
        uSpeed01: { value: 0 },
        uAspect: { value: 16 / 9 },
        uSkyColour: { value: new THREE.Color(0.2, 0.22, 0.26) },
        uSunColour: { value: new THREE.Color(0.9, 0.92, 0.96) },
      },
      vertexShader: VISOR_VERT,
      fragmentShader: VISOR_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.NormalBlending,
    })
    this.visorMesh = new THREE.Mesh(geo, this.visorMaterial)
    this.visorMesh.frustumCulled = false
    this.visorMesh.renderOrder = 40
    this.visorMesh.visible = false
    this.visorMesh.name = 'VisorRain'
    this.scene.add(this.visorMesh)
  }

  // =========================================================================
  // State
  // =========================================================================

  /**
   * @param {string} name one of WEATHER_STATES (legacy aliases accepted)
   * @param {{immediate?:boolean, transition?:number}} o
   */
  setState(
    name: string,
    { immediate = false, transition }: WeatherSetStateOptions = {},
  ): this {
    const key = resolveState(name)
    this.state = key
    this.target = { ...WEATHER_STATES[key] }
    if (transition !== undefined) this.transition = Math.max(0.001, transition)
    if (immediate) {
      this.params = { ...this.target }
      this.wetness = this.target.wetness
      this.rain = this.target.rain
      this.windAngle = 0.65
      this._seedWater(this.target.wetness)
      this._publishWorldMap()
      this._updateDeck()
      this._applySky(true)
      this._applyMaterials()
      if (this.lighting) this.lighting.refreshEnvironment()
    }
    return this
  }

  /**
   * Jump the water field straight to the steady state of a weather condition.
   *
   * `_stepWater` is an ODE whose fixed point is `inflow / removal`, so instead
   * of filling everything to capacity and waiting several minutes of simulated
   * running for a drying line to emerge, seed the ANSWER: lay down the rubber
   * profile the state implies (`lineSwept`) and evaluate the equilibrium
   * directly. A `?weather=drying` capture then opens on a bone-dry line with
   * damp edges and standing water in the basins, which is what the state means.
   *
   * The live simulation takes over from there unchanged — this is the same
   * equation, solved rather than integrated.
   */
  _seedWater(w: number): void {
    if (!this.circuit) return
    const n = this.n
    const t = this.target
    const rain = t.rain ?? 0
    const swept = t.lineSwept ?? 0
    const sun = this.sky ? this.sky.sunIntensity() : 0.5
    const evapK = 0.0045 + 0.03 * sun + 0.0025 * ((t.windSpeed ?? 5) / 10)

    for (let i = 0; i < n; i++) {
      let lineSum = 0
      for (let j = 0; j < LANES; j++) {
        const k = i * LANES + j
        // Traffic falls off as a Gaussian either side of the ideal line, with a
        // long tail — twenty cars do not all take the same line.
        const d = this.lineDist[k]
        const traffic =
          Math.exp(-d * d * 0.72) * 0.86 + Math.exp(-d * d * 0.1) * 0.14
        this.rubber[k] = swept * traffic
        const u = swept * traffic * 1.15
        this.usage[k] = u

        const b = this.basin[k]
        const cap = this._capacityAt(k) * w
        let wat: number
        if (rain > 0.02) {
          // Steady state under continuous rainfall: a swept lane settles at a
          // THINNER film, it does not go dry. That is a wet race, not a drying one.
          const inflow = rain * 0.34 * (0.62 + 0.38 * b)
          const removal = evapK * (1 - 0.6 * b) + 0.95 * u * (1 - 0.84 * b)
          wat = inflow / Math.max(removal, 1e-4)
        } else {
          // No inflow: whatever traffic has already cleared is gone for good.
          wat = cap * (1 - 0.94 * smoothstep(0.0, 0.95, u))
        }
        this.water[k] = clamp(Math.min(wat, cap), 0, 1)
        if (d < 0.5) lineSum = this.water[k]
      }
      this.dryness[i] = clamp(1 - lineSum * 1.35, 0, 1)
      this.lineUsage[i] = 0
    }
    this._refreshSampleView()
  }

  get label(): string {
    return this.params.label ?? WEATHER_STATES[this.state].label
  }

  /** Human-readable summary for the HUD. */
  get conditions(): WeatherConditions {
    return {
      label: this.label,
      state: this.state,
      wetness: this.wetness,
      rain: this.rain,
      surfaceWater: this.surfaceWater,
      lineWater: this.lineWater,
      windSpeed: this.params.windSpeed,
      drying: this.rain < 0.02 && this.surfaceWater > 0.02,
    }
  }

  // =========================================================================
  // Grip model — consumed by physics/vehicle.js
  // =========================================================================

  /** Bilinear water depth (0..1) at a track position. */
  waterDepthAt(s: number, lateral = 0): number {
    if (!this.circuit) return this.wetness
    const c = this.circuit
    const fi = c.wrapS(s) / c.step
    const i0 = Math.floor(fi) % this.n
    const i1 = (i0 + 1) % this.n
    const fs = fi - Math.floor(fi)
    const lf = clamp(
      (lateral - this.laneOffset[0]) / this.laneStep,
      0,
      LANES - 1.001,
    )
    const j0 = lf | 0,
      j1 = Math.min(LANES - 1, j0 + 1),
      fl = lf - j0
    const a = lerp(this.water[i0 * LANES + j0], this.water[i0 * LANES + j1], fl)
    const b = lerp(this.water[i1 * LANES + j0], this.water[i1 * LANES + j1], fl)
    return lerp(a, b, fs)
  }

  /** 1 = bone dry, 0 = standing water. */
  drynessAt(s: number, lateral = 0): number {
    return clamp(1 - this.waterDepthAt(s, lateral) * 1.35, 0, 1)
  }

  /**
   * Longitudinal/lateral grip multiplier, 1 = dry.
   *
   * The shape matters more than the numbers: a damp but rubbered-in line is
   * only slightly slower than dry, the transition off the line is sharp (this
   * is what makes a wet race), and standing water is a cliff.
   */
  gripAt(s: number, lateral = 0): number {
    if (!this.circuit) return 1 - this.wetness * 0.35
    const w = this.waterDepthAt(s, lateral)
    // 0.98 damp -> 0.80 wet line -> 0.58 off-line standing water.
    const film = smoothstep(0.0, 0.28, w)
    const deep = smoothstep(0.3, 0.85, w)
    return clamp(1 - film * 0.2 - deep * 0.24, 0.5, 1)
  }

  /**
   * Aquaplaning risk 0..1. The classic Horne relation puts the onset speed at
   * roughly 9*sqrt(tyre pressure in psi) knots for a smooth surface; an F1 wet
   * at ~22 psi lands near 42 knots (~22 m/s) in genuinely standing water, and
   * far higher once the tread can still clear it. Depth is what moves it.
   */
  aquaplaneRisk(s: number, lateral = 0, speed = 0): number {
    const w = this.waterDepthAt(s, lateral)
    const depth = smoothstep(0.34, 0.95, w)
    if (depth <= 0) return 0
    const onset = lerp(96, 30, depth) // m/s at which the film wins
    return clamp((speed - onset * 0.62) / (onset * 0.55), 0, 1) * depth
  }

  /**
   * Full surface probe. `Vehicle.surfaceProbe` only reads `grip` and `drag`
   * today; the rest is there for whoever wires aquaplaning into the tyre model.
   */
  probe(s: number, lateral = 0, speed = 0): WeatherSurfaceProbe {
    const water = this.waterDepthAt(s, lateral)
    const aqua = this.aquaplaneRisk(s, lateral, speed)
    return {
      water,
      aquaplane: aqua,
      // Aquaplaning is a collapse, not a slide: the contact patch leaves the
      // road entirely, so it multiplies on top of the wet grip loss.
      grip: this.gripAt(s, lateral) * (1 - aqua * 0.72),
      // Water resistance: roughly quadratic in speed, linear in depth.
      drag: water * water * 0.55 + water * 0.1,
    }
  }

  // =========================================================================
  // Per-frame
  // =========================================================================

  update(
    dt: number,
    cars?: readonly WeatherCar[] | null,
    focus?: THREE.Vector3 | null,
  ): void {
    if (!this.enabled || dt <= 0) return
    this.time += dt

    // --- parameter interpolation -------------------------------------------
    const k = 1 - Math.exp(-dt / this.transition)
    const p = this.params,
      t = this.target
    const pr = p as unknown as Record<string, string | number>
    const tr = t as unknown as Record<string, string | number>
    for (const key of Object.keys(t)) {
      if (typeof tr[key] !== 'number') {
        pr[key] = tr[key]
        continue
      }
      pr[key] = lerp(
        pr[key] as number,
        tr[key] as number,
        key === 'rain' ? Math.min(1, k * 3.2) : k,
      )
    }
    this.wetness = p.wetness
    this.rain = p.rain

    // Wind wanders slowly; gusts are what make rain look alive.
    this.windAngle +=
      (Math.sin(this.time * 0.11) + Math.sin(this.time * 0.037) * 0.6) *
      dt *
      0.06
    const gust =
      1 + Math.sin(this.time * 0.83) * 0.16 + Math.sin(this.time * 0.29) * 0.1
    const ws = p.windSpeed * gust
    this.wind.set(
      Math.sin(this.windAngle) * ws,
      0,
      Math.cos(this.windAngle) * ws,
    )

    this._stepWater(dt, cars)
    this._updateDeck()
    this._applySky(false)
    this._applyMaterials()
    this._updateRain(dt, focus)
    this._updateSprayField(dt, cars)
    this._updateMist()
    this._updateVisor(dt, cars)

    this._mapAge += dt
    if (this._mapAge >= MAP_PERIOD) {
      this._mapAge = 0
      this._publishWorldMap()
    }
  }

  // -- water simulation -----------------------------------------------------

  _stepWater(dt: number, cars?: readonly WeatherCar[] | null): void {
    if (!this.circuit) return
    const n = this.n
    const water = this.water,
      usage = this.usage,
      basin = this.basin

    // Cars wipe the water they drive through. Deposit first so the pass below
    // sees this frame's traffic.
    if (cars) {
      for (const car of cars) {
        const v = car.vehicle
        if (!v || v.speed < 3) continue
        const i = this.circuit.sampleIndex(v.trackS)
        const lf = clamp(
          (v.trackLateral - this.laneOffset[0]) / this.laneStep,
          0,
          LANES - 1,
        )
        const j0 = Math.round(lf)
        const speedF = clamp(v.speed / 55, 0, 1.15)
        // A car is ~2 m wide on a ~0.7 m lane pitch: three lanes, weighted.
        for (let dj = -2; dj <= 2; dj++) {
          const j = j0 + dj
          if (j < 0 || j >= LANES) continue
          const wj = Math.exp(-(dj * dj) / 1.8)
          for (let di = -2; di <= 2; di++) {
            const ii = (i + di + n) % n
            usage[ii * LANES + j] = Math.min(
              2.4,
              usage[ii * LANES + j] + speedF * wj * 0.55,
            )
          }
        }
      }
    }

    const rain = this.rain
    const sun = this.sky ? this.sky.sunIntensity() : 0.5
    const rubber = this.rubber
    // Rubber builds where traffic runs and is scrubbed away by standing water.
    // TAU_LAY ~ 95 s of continuous traffic to saturate a lane, which at racing
    // speed is a handful of laps — the drying line arrives on the timescale a
    // driver would expect it to, not instantly and not never.
    const layK = dt / 95
    const washK = dt / 260

    // THE MODEL. Deposition is a source term; removal is PROPORTIONAL TO DEPTH
    // (a tyre displaces a fraction of the film it rolls over, and evaporation
    // scales with wetted area). That single choice is what makes the whole
    // thing behave: the equilibrium depth is source / removal, so in heavy rain
    // the racing line settles at a THINNER film rather than going dry, and the
    // moment the rain stops the same equation becomes an exponential decay
    // whose rate is set by how much traffic that lane sees. A drying line
    // appears on its own, and no amount of running can clear a basin.
    const inflow = rain * 0.34 * dt
    const evapK = 0.0045 + 0.03 * sun + 0.0025 * (this.params.windSpeed / 10)
    const wipeK = 0.95
    const usageDecay = Math.exp(-dt * 1.4)
    // The sky's own wetness target is a ceiling: a state with wetness 0 must
    // actually dry out, even where the basins would hold water forever.
    const ceiling = this.params.wetness

    let sum = 0,
      lineSum = 0
    for (let i = 0; i < n; i++) {
      const racing = this.circuit.samples[i].racing
      const lineLane = clamp(
        (racing - this.laneOffset[0]) / this.laneStep,
        0,
        LANES - 1,
      )
      const li = Math.round(lineLane)
      for (let j = 0; j < LANES; j++) {
        const kk = i * LANES + j
        const b = basin[kk]
        let w = water[kk]
        const u = usage[kk]
        usage[kk] = u * usageDecay

        // Slow rubber integral (see `_capacityAt`).
        const r = rubber[kk]
        rubber[kk] = clamp(r + u * layK - r * washK * (0.3 + w * 3.0), 0, 1)
        const cap =
          (0.34 + 0.66 * b) *
          (1 - 0.62 * smoothstep(0.05, 0.85, rubber[kk])) *
          ceiling

        w += inflow * (0.62 + 0.38 * b)
        // A basin cannot be swept clean — the water runs straight back in.
        // That is exactly why a drying line follows the crown and never the
        // gutter, and why the puddles are the last thing to go.
        // Three removal channels: evaporation, this frame's tyres, and gravity
        // draining off a polished rubbered surface that water cannot key into.
        const removal =
          evapK * (1 - 0.6 * b) +
          wipeK * u * (1 - 0.84 * b) +
          0.085 * rubber[kk] * (1 - 0.7 * b)
        w -= w * Math.min(0.95, removal * dt)
        // Drainage back toward what this weather can hold.
        if (w > cap) w -= (w - cap) * Math.min(1, dt * 0.5)
        water[kk] = w < 0 ? 0 : w > 1 ? 1 : w
        sum += water[kk]
      }
      lineSum += water[i * LANES + li]
      // Legacy per-sample view: dryness on the racing line.
      this.dryness[i] = clamp(1 - water[i * LANES + li] * 1.35, 0, 1)
      this.lineUsage[i] = usage[i * LANES + li]
    }
    this.surfaceWater = sum / (n * LANES)
    this.lineWater = lineSum / n

    this._sampleViewAge = (this._sampleViewAge ?? 0) + dt
    if (this._sampleViewAge > 0.2) {
      this._sampleViewAge = 0
      this._refreshSampleView()
    }
  }

  _refreshSampleView(): void {
    const d = this._texData
    for (let i = 0; i < this.n; i++) {
      const b = Math.round(clamp(this.dryness[i], 0, 1) * 255)
      d[i * 4] = b
      d[i * 4 + 1] = b
      d[i * 4 + 2] = b
    }
    this.trackWetnessTexture.needsUpdate = true
  }

  // -- sky / lighting / exposure -------------------------------------------

  _applySky(immediate: boolean): void {
    const p = this.params
    const sky = this.sky
    if (sky) {
      sky.setClouds({
        coverage: p.cloudCoverage,
        density: p.cloudDensity,
        base: p.cloudBase,
        thickness: p.cloudThickness,
      })
      // A thick deck is a DARK sky, not just a cloudy one. Dimming the sky's
      // own radiance alongside the key light is what stops the auto-exposure
      // from clawing the brightness back and blowing the cloud tops out.
      sky.uniforms.uIntensity.value = this._skyIntensity0 * p.skyDim
      sky.windSpeed = this._skyWind0 * (0.7 + p.windSpeed / 9)
    }

    const lighting = this.lighting
    if (lighting) {
      // syncToSky() rewrites sun.intensity from the sky alone, so it has to run
      // BEFORE the weather scale is applied on top of it.
      if (immediate) lighting.syncToSky()
      const sunI = sky ? sky.sunIntensity() : 0.8
      // Same formula lighting.syncToSky() uses, scaled — lighting reads the
      // ratio back as `_weatherScale`, so the night floodlights survive.
      lighting.sun.intensity = (0.35 + 3.6 * sunI) * p.sunScale
      // `envScale` is a RATIO (1.00 dry, 1.22 storm), not an absolute. It used
      // to go through `setEnvironmentIntensity`, which takes an absolute — so
      // `setState('dry')` at boot overwrote `lighting`'s calibrated sky/sun
      // split with a flat 1.0 and the shadows went black. See the two-field note
      // on `baseEnvironmentIntensity` in lighting.js.
      lighting.setEnvironmentScale(p.envScale)
      /**
       * EXPOSURE TRIM, in stops.
       *
       * This used to be written to `sky.exposureCompensation`, which
       * `lighting._updateExposure()` does read — but `sky.js` assigns that same
       * field from its own time-of-day profile on every update, so the weather's
       * trim was silently clobbered before it was ever consumed. Measured: a
       * sweep from ev = -0.06 to -0.75 moved the metered exposure by exactly
       * zero. Scaling `exposureBias` is algebraically the same control
       * (`e = bias / (1.2 * 2^target)`, so bias *= 2^ev shifts the result by ev
       * stops) and nothing else writes it.
       */
      lighting.exposureBias = this._exposureBias0 * Math.pow(2, p.ev)
      lighting.aerialStrength = this._aerialStrength0 * p.fogScale
      // Mist hugs the ground: shortening the haze height scale concentrates the
      // in-scattering into the first few metres of air.
      lighting.aerialHeightScale = lerp(this._aerialHeight0, 420, p.mist)
    }
  }

  _applyMaterials(): void {
    const p = this.params
    const film = clamp(this.surfaceWater * 2.2, 0, 1)
    const u = this.trackUniforms
    if (u) {
      // uWetGlobal is a FADE, not a depth scale. It used to be
      // `surfaceWater * 3` , which meant the mean water over the whole circuit
      // multiplied every LOCAL depth: in the drying state a 0.30-deep puddle was
      // read by the shader as 0.09, and puddles and basins effectively did not
      // exist. It saturates as soon as there is any water at all, so the ONLY
      // thing that decides how wet a given square metre looks is the water field.
      u.uWetGlobal.value = clamp(
        Math.max(this.surfaceWater, p.wetness * 0.35) * 9,
        0,
        1,
      )
      u.uWetTime.value = this.time
      u.uWetRain.value = clamp(this.rain * 1.15, 0, 1)
      u.uWetWind.value.set(this.wind.x, this.wind.z)
      // Likewise a permission, gated locally by depth x basin inside the shader.
      u.uWetPuddle.value = clamp(
        Math.max(p.wetness, this.surfaceWater * 2.4) * 2.4,
        0,
        1,
      )
    }
    if (this.trackMaterial) {
      /**
       * ENERGY CONSERVATION AT GRAZING INCIDENCE — capped at 1.0, not 1.35.
       *
       * The old value claimed 1.35 was "as far as this can go before wet tarmac
       * starts out-radiating the sky", which is the wrong way round: at the
       * grazing angles a wet track spends most of its screen area at, Fresnel
       * already takes the reflectance to ~1, so an envMapIntensity of 1.35 has
       * the road returning 135% of the sky that lights it. The visible result was
       * that the far half of every long-lens shot went PALER than the ceiling
       * above it — a milky wash exactly where the frame should be at its most
       * mirror-black. Water reflects all of the sky at grazing incidence and
       * never more, and the header of this file already said so.
       */
      this.trackMaterial.envMapIntensity = lerp(this._trackEnv0, 1.0, film)
    }
    for (const s of this.secondary) {
      const m = s.mat
      m.roughness = lerp(s.rough0, s.rough0 * s.rough, film)
      if (s.colour0 && m.color)
        m.color.copy(s.colour0).multiplyScalar(lerp(1, s.darken, film))
      m.envMapIntensity = lerp(s.env0, s.env0 * 1.8 + 0.25, film)
    }
    for (const m of this.carMaterials)
      m.setWetness?.(clamp(film * 0.85 + this.rain * 0.35, 0, 1))
    // Rain lights come on with the spray, exactly as the regulations require.
    const lightOn = this.rain > 0.1 || this.surfaceWater > 0.12
    if (lightOn !== this._rainLightOn) {
      this._rainLightOn = lightOn
      for (const m of this.carMaterials) m.setRainLight?.(lightOn)
    }
    if (this.particles) {
      // `setWetness` is what suppresses dry smoke and dust in the rain, so it
      // still gets the true film depth.
      this.particles.setWetness?.(clamp(film, 0, 1))
      /**
       * BUT: `fx/particles.js` also runs its own spray pool from
       * `driveFromCar(car, dt, wetness)`, and `setWetness` takes that pool to
       * uOpacity 1.0. With this module now owning a full entrained rooster tail,
       * the two systems double-count, and measurement showed it was the
       * PARTICLES pool — not this one — that turned a long-lens broadcast shot
       * into an opaque white wall across two thirds of the frame (hiding the
       * spray mesh entirely left the wall untouched; damping this uniform
       * removed it).
       *
       * The division of labour: particles.js keeps the tight, bright spray at
       * the contact patches, weather.js owns the plume. This is the only place
       * this module reaches into another's internals, it is one uniform, and it
       * is applied after their own setter so nothing is fighting over it.
       */
      const pool = this.particles.spray?.material?.uniforms?.uOpacity
      if (pool) pool.value = clamp(film * 1.6, 0, 1) * 0.3
    }
  }

  /**
   * Absolute ambient radiance of whatever is actually above the car — the
   * atmosphere probes when the sky is open, the stratus ceiling when it is
   * not. Rain, spray and mist are all optically thick water: their radiance is
   * this number times an albedo, and authoring them any other way is how a
   * spray plume ends up brighter than the sky it is lit by.
   */
  _ambientRadiance(): number {
    const p = this.params
    const open = this.sky ? this.sky.averageLuminance() : 0.25
    const deck = (p.deck ?? 0) * (p.deckLum ?? 0)
    return Math.max(open * (1 - (p.deck ?? 0) * 0.55), deck * 0.92)
  }

  // -- rain -----------------------------------------------------------------

  _updateRain(dt: number, focus?: THREE.Vector3 | null): void {
    if (!this.rainMesh) return
    const u = this.rainMaterial.uniforms
    const cam = this.camera
    const eye = cam ? cam.position : (focus ?? _v.set(0, 0, 0))

    if (cam) {
      if (!this._camPrimed) {
        this._camPrev.copy(eye)
        this._camPrimed = true
      }
      _prevCam.copy(eye).sub(this._camPrev).divideScalar(Math.max(dt, 1e-4))
      // Heavy smoothing: a capture teleports the camera and an un-smoothed
      // velocity would turn one frame of rain into radial white noise.
      this._camVel.lerp(_prevCam, clamp(dt * 6, 0, 1))
      if (this._camVel.lengthSq() > 160 * 160) this._camVel.setLength(160)
      this._camPrev.copy(eye)
      u.uAspect.value = cam.aspect || 16 / 9
    }

    const rain = this.rain
    this.rainMesh.visible = rain > 0.015
    if (!this.rainMesh.visible) return

    u.uTime.value = this.time
    u.uCamPos.value.copy(eye)
    u.uCamVel.value.copy(this._camVel)
    u.uWind.value.copy(this.wind).multiplyScalar(0.55)
    // Terminal velocity of a raindrop is 5-9 m/s; heavier rain = bigger drops.
    u.uFall.value = lerp(5.4, 9.2, rain)
    u.uShutter.value = lerp(0.014, 0.024, rain)
    u.uMaxStreak.value = lerp(0.45, 1.05, rain)
    u.uDensity.value = clamp(0.14 + rain * 0.86, 0, 1)
    u.uWidthPx.value = lerp(0.0055, 0.0115, rain)
    // Streaks are the only cue that it is RAINING rather than that the track is
    // merely wet, and the previous 0.42 ceiling lost them entirely against a
    // bright overcast deck. They still peak well below the 1.25 bloom threshold
    // because the colour below is an albedo times the ambient radiance.
    u.uOpacity.value = clamp(0.14 + rain * 0.5, 0, 0.66)

    // Rain is lit by the sky it falls through, plus a little direct sun.
    if (this.sky) {
      this.sky.skyColour(_col)
      _col.multiplyScalar(this._ambientRadiance() * 1.15)
      this.sky.sunColour(_col2)
      _col2.multiplyScalar(
        this.sky.sunIntensity() * this.params.sunScale * 0.16,
      )
      u.uColour.value.copy(_col).add(_col2)
    }
  }

  // -- spray ----------------------------------------------------------------

  _updateSprayField(dt: number, cars?: readonly WeatherCar[] | null): void {
    if (!this.sprayMesh) return
    if (cars && this.surfaceWater > 0.008) {
      for (const car of cars) this._emitCarSpray(car, dt)
    }
    this._updateSpray(dt)

    const u = this.sprayMaterial.uniforms
    if (this.sky && this.camera) {
      this.sky.skyColour(_col)
      // An optically thick cloud of water droplets cannot out-radiate the sky
      // that lights it; 1.05 is the multiple-scattering bonus and nothing more.
      u.uSkyColour.value
        .copy(_col)
        .multiplyScalar(this._ambientRadiance() * 1.05)
      this.sky.sunColour(_col2)
      u.uSunColour.value
        .copy(_col2)
        .multiplyScalar(
          clamp(this.sky.sunIntensity() * this.params.sunScale * 0.55, 0, 0.55),
        )
      // Sun direction in view space, pointing FROM the fragment toward the sun.
      _v.copy(this.sky.sunDirection).transformDirection(
        this.camera.matrixWorldInverse,
      )
      u.uSunDirView.value.copy(_v)
    }
    u.uOpacity.value = 1
  }

  // -- mist -----------------------------------------------------------------

  _updateMist(): void {
    if (!this.mistMesh) return
    const m = clamp(this.params.mist, 0, 1)
    this.mistMesh.visible = m > 0.02
    if (!this.mistMesh.visible) return
    const u = this.mistMaterial.uniforms
    u.uTime.value = this.time
    u.uWindXZ.value.set(this.wind.x * 0.16, 0, this.wind.z * 0.16)
    // Banks have to be a readable FEATURE — a discrete sheet lying in a dip with
    // the barrier showing through it — not a global veil. At 0.15 they were below
    // the noise floor of the aerial perspective they were sitting inside, so the
    // only mist in the frame came from fog and read as a flat wash.
    u.uOpacity.value = m * 0.42
    if (this.sky) {
      this.sky.skyColour(_col)
      u.uColour.value.copy(_col).multiplyScalar(this._ambientRadiance() * 0.85)
    }
  }

  // -- visor ----------------------------------------------------------------

  _updateVisor(dt: number, cars?: readonly WeatherCar[] | null): void {
    if (!this.visorMesh) return
    const mode = this.rig?.mode
    const inHelmet = mode === 'cockpit' || mode === 'halo'
    const amount = inHelmet ? clamp(this.rain * 1.25, 0, 1) : 0
    this._visorAmount = lerp(
      this._visorAmount ?? 0,
      amount,
      clamp(dt * 2.5, 0, 1),
    )
    this.visorMesh.visible = this._visorAmount > 0.02
    if (!this.visorMesh.visible) return
    const u = this.visorMaterial.uniforms
    u.uTime.value = this.time
    u.uAmount.value = this._visorAmount * 0.85
    const speed = cars?.[0]?.vehicle?.speed ?? 0
    u.uSpeed01.value = clamp(speed / 80, 0, 1)
    u.uAspect.value = this.camera?.aspect ?? 16 / 9
    if (this.sky) {
      this.sky.skyColour(_col)
      u.uSkyColour.value
        .copy(_col)
        .multiplyScalar(this._ambientRadiance() * 1.4)
      this.sky.sunColour(_col2)
      u.uSunColour.value
        .copy(_col2)
        .multiplyScalar(this.sky.sunIntensity() * this.params.sunScale * 0.4)
    }
  }

  // =========================================================================

  dispose(): void {
    this.deckMesh?.geometry.dispose()
    this.deckMaterial?.dispose()
    this.rainMesh?.geometry.dispose()
    this.rainMaterial?.dispose()
    this.sprayMesh?.geometry.dispose()
    this.sprayMaterial?.dispose()
    this.mistMesh?.geometry.dispose()
    this.mistMaterial?.dispose()
    this.visorMesh?.geometry.dispose()
    this.visorMaterial?.dispose()
    this.trackWetnessTexture?.dispose()
    this.wetMapTexture?.dispose()
  }
}
