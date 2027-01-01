import { excludeFromMirror, RoadMirror } from './rendering/roadMirror'
import {
  createRenderer,
  useNodeRoadMaterial,
  useNodeTrackMaterials,
  type FormulaRenderer,
} from './rendering/renderer'
import { NodePostFX } from './rendering/postfx.tsl'
import { createNodeBodyRain } from './rendering/weather/bodyRain'
import { carPaintId } from './rules'
import { DrivingGuide } from './rendering/drivingGuide'
import type { FrontEndConfig } from './types'
import {
  applySceneryLevel,
  sceneryLevelAtDistance,
  sceneryLevels,
  sceneryRule,
  updateSceneryLevel,
  type SceneryLevels,
} from 'tinker-share/scenes/track/world/sceneryLod'
import { CarLOD } from './rendering/lod/carLod'
import {
  CHUNK_PAD,
  chunkWorld,
  type WorldChunk,
} from 'tinker-share/lib/models/worldChunk'
import {
  DEFAULT_QUALITY,
  QUALITY,
  type AntiAliasing,
  type QualityTier,
} from './rendering/quality'
import { applyDebugFlags } from '../lib/debug'
import getUrlParam from 'licia/getUrlParam'
import random from 'licia/random'
import sleep from 'licia/sleep'

import * as THREE from 'three'

import { assets } from 'tinker-share/models/vehicles/formula1'
import { Input } from '../lib/input'
import { Sky } from 'tinker-share/lib/rendering/atmosphericSky'
import { TrackProbes } from './rendering/trackProbes'
import { Lighting } from './rendering/lighting'
import { batchScenery } from './rendering/sceneryBatches'
import type { GpuProfile } from 'tinker-share/lib/debug'
import { SkyPanorama } from 'tinker-share/lib/rendering/skyPanorama'
import { MountainPanorama } from 'tinker-share/lib/rendering/mountainPanorama'
import {
  DEFAULT_WEATHER_ID,
  WeatherController,
  type WeatherId,
} from './rendering/weather'
import { Circuit } from 'tinker-share/scenes/track/circuit'
import { resolveTrackEnvironment } from 'tinker-share/scenes/track/circuit/environment'
import { getTrackDefinition } from 'tinker-share/scenes/track'
import {
  prepareExteriorAccess,
  prepareTrack,
  prepareWorldPartitions,
} from './prepareTrack'
import { installRacingLine } from './car/racingLine'
import {
  prewarmTextures,
  prewarmPlayerLivery,
} from './rendering/textures/prewarmTextures'
import {
  Environment,
  type EnvironmentDetail,
} from 'tinker-share/scenes/track/world/environment'

import { OpponentField, type OpponentCar } from './car/opponents'

import { fullGrid, type GridEntry } from './car/teams'

import { CameraRig } from './rendering/cameras/rig'
import type { FollowTarget } from './rendering/cameras/types'

import type { HUD } from '../ui/hud'
import type { GameUI } from '../ui/gameUI'
import type { CarDot } from '../ui/hud/types'

import { Particles } from './rendering/effects/particles'

import { EngineAudio } from '../lib/audio'
import { RaceSession } from './session'
import type { RaceSnapshot as SessionRaceSnapshot } from './types'

import { applyWakes } from './car/vehicle/wakes'
import { clamp } from 'tinker-share/lib/math'

const FIXED_DT = 1 / 60

/** Module-level scratch — nothing on the per-frame path may allocate. */
const _camVel = new THREE.Vector3()
const _camInvQ = new THREE.Quaternion()
const _fwd = new THREE.Vector3()
const _tmp = new THREE.Vector3()

/** Camera modes bolted to the car: onboard treatment (long shutter, vanishing-point smear). */
const ONBOARD_MODES = new Set([
  'chase',
  'highChase',
  'helmet',
  'cockpit',
  'bumper',
  'rear',
])
/** Low external director shots that can clip into opponents or barriers. */
const LOW_DIRECTOR_MODES = new Set(['side', 'front', 'trackside'])
const AUTO_CAM_MODES = [
  'highChase',
  'chase',
  'helmet',
  'cockpit',
  'bumper',
  'side',
  'front',
  'rear',
  'trackside',
] as const

const MOUNTAIN_BY_WEATHER: Record<
  WeatherId,
  { haze: number; overcast: number }
> = {
  clear: { haze: 0.42, overcast: 0.0 },
  overcast: { haze: 0.92, overcast: 0.52 },
  rain: { haze: 1.85, overcast: 0.96 },
}

interface EngineOptions {
  maxPixelRatio?: number
  timeOfDay?: number
  detail?: EnvironmentDetail
  laps?: number
}

interface EngineStats {
  fps: number
  drawCalls: number
  triangles: number
  simMs: number
  renderMs: number
  carLod: [number, number, number, number]
  carsOffscreen: number
  worldChunks: number
}

const RESOLUTION_STEP = 0.05

export class Engine {
  container: HTMLElement
  opts: EngineOptions
  running: boolean
  frozen: boolean
  accumulator: number
  frame: number
  lastTime: number
  ready: boolean

  stats: EngineStats

  renderer!: FormulaRenderer
  scene!: THREE.Scene
  camera!: THREE.PerspectiveCamera
  fog: THREE.FogExp2 | null

  sky!: Sky
  skyPanorama!: SkyPanorama
  mountainPanorama!: MountainPanorama
  lighting!: Lighting
  gpuProfile?: GpuProfile
  weather!: WeatherController
  private readonly rainFlows: THREE.Vector3[] = []
  private readonly nodeBodyRain = new WeakMap<
    OpponentCar,
    {
      mesh: THREE.Mesh
      dry: THREE.Material | THREE.Material[]
      wet: THREE.Material | THREE.Material[]
    }[]
  >()
  postfx!: NodePostFX

  circuit!: Circuit
  environment!: Environment
  entries!: ReturnType<typeof fullGrid>
  field!: OpponentField
  player!: OpponentCar

  input!: Input
  rig!: CameraRig
  /** The live follow target handed to the rig — the same object it holds. */
  _target!: FollowTarget & { speed: number }
  hud!: HUD
  particles!: Particles
  audio!: EngineAudio
  private drivingGuide!: DrivingGuide
  session!: RaceSession

  /** Screen-size car LOD. `?lod=0` disables it for A/B measurement. */
  carLod: CarLOD
  lodEnabled: boolean
  private readonly frameTimes = new Float64Array(60)
  private frameTimeSum = 0
  private frameCount = 0
  private selectedLivery = 0
  private trackProbes?: TrackProbes
  private nodeRoadMirror?: {
    mirror: RoadMirror
    ready: { value: number }
    exclusions: THREE.Object3D[]
  }
  private readonly reflectionSize = new THREE.Vector2()

  private _bakeGen = 0
  private mirrorTarget?: THREE.RenderTarget
  private readonly mirrorCamera = new THREE.PerspectiveCamera(18, 6, 0.4, 1500)
  private readonly hudRows: SessionRaceSnapshot['standings'] = []
  private readonly hudDots: CarDot[] = []
  readonly lifetime = new AbortController()
  /** Previous frame's camera position — the motion-blur cut detector. */
  _prevCamPos: THREE.Vector3
  _camCut: boolean
  /** Auto-director view: randomly hops between the other camera modes. */
  _autoCam = false
  _autoCamTimer = 0
  _prevDifficulty = ''
  _savedCamMode = 'chase'

  _worldChunks: WorldChunk<SceneryLevels>[]
  private reflectionLodChunks: WorldChunk<SceneryLevels>[] = []
  private reflectionTrees: WorldChunk<SceneryLevels>[] = []
  private reflectionLodChanges: {
    mesh: THREE.Mesh
    geometry: THREE.BufferGeometry
    material: THREE.Material | THREE.Material[]
  }[] = []
  /** Latched by the first manual shift. */
  /** `?fogk=` extinction scale. */
  _fogK: number | undefined
  /** `?fogh=` aerosol scale height. */
  /** The resize listener, so `dispose()` can remove it. */
  _onResize: () => void
  private resizeObserver?: ResizeObserver
  _raf: number | null

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ui: GameUI,
    opts: EngineOptions = {},
  ) {
    this.container = canvas.parentElement!
    this.opts = opts
    this.running = false
    this.frozen = false
    this.accumulator = 0
    this.frame = 0
    this.lastTime = 0
    this.ready = false

    this.stats = {
      fps: 0,
      drawCalls: 0,
      triangles: 0,
      simMs: 0,
      renderMs: 0,
      carLod: [0, 0, 0, 0],
      carsOffscreen: 0,
      worldChunks: 0,
    }
    this.carLod = new CarLOD()
    this.lodEnabled = true

    this._prevCamPos = new THREE.Vector3()
    this._camCut = true

    this.fog = null
    this._worldChunks = []
    this._fogK = undefined
    this._raf = null
    this._onResize = () => this.resize()
  }

  async init(config?: FrontEndConfig): Promise<this> {
    await this.ui.loadingStep('loadingRenderer')
    if (config) this.quality = config.quality
    const width = this.container.clientWidth || window.innerWidth
    const height = this.container.clientHeight || window.innerHeight

    this.renderer = await createRenderer({
      canvas: this.canvas,
      antialias: false, // Anti-aliasing is handled by the post-processing pipeline.
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
      alpha: false,
    })
    this.lifetime.signal.throwIfAborted()
    const renderer = this.renderer
    this.renderer.setPixelRatio(this.renderRatio(width, height))
    this.renderer.setSize(width, height, false)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // Tone mapping belongs to PostFX: three only applies `renderer.toneMapping` when drawing to the canvas, so ACESFilmic here double-maps anything drawn straight to screen. `toneMappingExposure` remains the shared scalar lighting.js meters into.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.info.autoReset = false

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.25, 6000)
    this.camera.position.set(0, 3, 10)

    await this.ui.loadingStep('loadingLighting')
    const track = getTrackDefinition(config?.trackId)
    const { timeOfDay } = resolveTrackEnvironment(track)
    const defaultTimeOfDay =
      this.opts.timeOfDay ?? (timeOfDay === 'night' ? 22 : 15.35)
    this.sky = new Sky({
      timeOfDay: defaultTimeOfDay,
      northOffset: 118,
      cloudSeed: random(0, 999_999),
      cloudCoverage: 0.4,
      cloudThickness: 2350,
      cloudDensity: 0.8,
      cloudGain: 0.36,
      cloudContrast: 2.6,
      cirrusAmount: 0.24,
      cirrusOpacity: 0.26,
    })
    // Offset cloud drift so every race gets a fresh sky layout.
    this.sky.time = Math.random() * 18000
    this.sky.update(0)
    this.sky.mesh.userData.excludeFromGBuffer = true
    const useLiveSky = getUrlParam('livesky') === '1'
    this.sky.mesh.visible = useLiveSky
    this.scene.add(this.sky.mesh)
    this.skyPanorama = new SkyPanorama(this.sky, 4096)
    this.skyPanorama.mesh.visible = !useLiveSky
    this.scene.add(this.skyPanorama.mesh)
    this.mountainPanorama = new MountainPanorama(this.sky, 4096)
    this.scene.add(this.mountainPanorama.mesh)
    this.lighting = new Lighting(this.renderer, this.scene, this.sky, {
      carShadowSize: QUALITY[this.quality].carShadowSize,
    })
    this.lighting.setCamera(this.camera)
    this.lighting.setReducedDetail(this.quality === 'ultra')
    this.weather = new WeatherController(
      this.scene,
      this.camera,
      this.sky,
      this.lighting,
      defaultTimeOfDay,
      {
        getCars: () => this.field?.activeCars ?? [],
        getCircuit: () => this.circuit,
        reducedRainEffects: () => this.quality === 'ultra',
      },
    )
    this.weather.apply(config?.weather ?? DEFAULT_WEATHER_ID)
    this._bakePanoramas(Math.random() * 100)

    this.fog = new THREE.FogExp2(0x9fb6cf, 0.00085)
    this.scene.fog = this.fog
    this._syncFog()

    await this.ui.loadingStep('loadingTextures')
    const player = {
      driver: config?.driver ?? 0,
      livery: config ? carPaintId(config.livery, config.palette) : 0,
    }
    const [preparedTrack] = await Promise.all([
      prepareTrack(track),
      prewarmTextures(player, (completed, total) =>
        this.ui.loadingProgress(completed, total),
      ),
    ])
    this.lifetime.signal.throwIfAborted()
    this.circuit = new Circuit({ track, layout: preparedTrack.layout })
    if (preparedTrack.ai)
      installRacingLine(
        this.circuit,
        preparedTrack.ai.offsets,
        preparedTrack.ai.limit,
      )

    await this.ui.loadingStep('buildingCircuit')
    this.environment = new Environment(this.circuit, {
      detail: this.opts.detail ?? 'high',
      showShortGrass: true,
    })
    this.scene.add(this.circuit.build())
    {
      const mirror = new RoadMirror(this.circuit, (camera, scale) =>
        this.lighting.reuseShadowsDuring(() =>
          this.renderReflection(camera, scale, this.reflectionTrees),
        ),
      )
      mirror.scale = this.quality === 'low' ? 0.35 : 0.5
      this.nodeRoadMirror = {
        mirror,
        ready: useNodeRoadMaterial(
          this.circuit.group,
          this.lifetime.signal,
          mirror,
        ),
        exclusions: [],
      }
      this.lifetime.signal.addEventListener(
        'abort',
        () => mirror.target.dispose(),
        { once: true },
      )
    }
    const envGroup = await this.environment.build(
      (step) => this.ui.loadingStep(step),
      {
        terrain: preparedTrack.terrain,
        planExterior: async (env) => {
          const plan = await prepareExteriorAccess(env, track, preparedTrack)
          this.lifetime.signal.throwIfAborted()
          return plan
        },
      },
    )
    const convertTrackMaterial = useNodeTrackMaterials(
      envGroup,
      this.lifetime.signal,
    )
    this.scene.add(envGroup)
    if (this.environment.shortGrass)
      this.scene.add(this.environment.shortGrass.group)
    this.lighting.setTowerLights(
      this.environment.floodlightSpots,
      this.environment.floodlightMats,
    )

    this.lighting.setStaticShadowCasters(
      [this.circuit.group, envGroup],
      this.environment.dryWeatherSpectators,
    )

    // Split track-wide meshes for frustum culling and scenery LOD.
    this._worldChunks = []
    this.reflectionLodChunks = []
    this.reflectionTrees = []
    if (getUrlParam('chunk') !== '0') {
      await this.ui.loadingStep('loadingCulling')
      const batched = batchScenery(envGroup, this.lifetime.signal)
      const worldRoots = [this.circuit.group, envGroup]
      const chunkOptions = {
        // Split lap-length strips by extent even when they have few triangles.
        meshChunkCount: ({ name }: THREE.Mesh) => {
          if (name === 'KerbsPainted') return 32
          if (name === 'TrackSurface' || name === 'RunOff' || name === 'Verge')
            return 24
        },
        ruleFor: (mesh: THREE.InstancedMesh) => {
          const rule = sceneryRule(mesh)
          // Each pose and outfit already has its own instance batch. A larger
          // cell avoids splitting small groups of people into several draws.
          return rule && mesh.name.startsWith('People-')
            ? { ...rule, cell: 64 }
            : rule
        },
        levelsFor: (mesh: THREE.Mesh) => {
          const levels = sceneryLevels(mesh, sceneryRule(mesh))
          if (levels?.materials)
            levels.materials = levels.materials.map(convertTrackMaterial)
          return levels
        },
      }
      const partitions = await prepareWorldPartitions(worldRoots, chunkOptions)
      this.lifetime.signal.throwIfAborted()
      const r = chunkWorld(worldRoots, { ...chunkOptions, partitions })
      this._worldChunks = r.chunks
      this.reflectionLodChunks = r.chunks.filter((chunk) => chunk.lod)
      this.reflectionTrees = this.reflectionLodChunks.filter(
        (c) => c.lod?.projected,
      )
      this.stats.worldChunks = r.after
      console.info(
        `[formula] world chunking: split ${r.replaced} oversized meshes; ` +
          `static world meshes ${r.before} -> ${r.after}, ${batched} building meshes merged`,
      )
      if (getUrlParam('chunk') === 'log')
        console.info('[formula] chunked: ' + r.log.join(' '))
    }

    if (getUrlParam('probes') !== '0') {
      this.trackProbes = new TrackProbes(
        renderer,
        this.lighting.pmrem,
        this.circuit,
      )
    }

    this.environment.dryWeatherSpectators.visible = !this.weather.isWet

    // Matrix flags freeze transforms, but Three.js still visits every descendant.
    for (const root of [this.circuit.group, envGroup]) {
      root.updateMatrixWorld(true)
      root.traverse((node) => {
        node.matrixAutoUpdate = false
        node.matrixWorldAutoUpdate = false
      })
      root.updateMatrixWorld = () => {}
    }

    await this.ui.loadingStep('loadingGrid')
    this.entries = this.gridForDriver(config?.driver ?? 0)
    this.selectedLivery = config ? carPaintId(config.livery, config.palette) : 0
    this.field = new OpponentField({
      barriers: this.environment.barrierContacts,
      groundProbe: this.environment.sampleDrivingGround.bind(this.environment),
      circuit: this.circuit,
      scene: this.scene,
      entries: this.entries,
      playerLivery: this.selectedLivery,
      playerIndex: 0,
    })
    this.player = this.field.player
    this.drivingGuide = new DrivingGuide(
      this.circuit,
      this.field.line,
      this.field.profile,
    )
    this.scene.add(this.drivingGuide)
    for (const car of this.field.cars) this.attachBodyRain(car)

    await this.ui.loadingStep('loadingSystems')
    this.input = new Input(window)
    this.rig = new CameraRig(this.camera, {
      circuit: this.circuit,
      barrierLimit: (s, side) => this.environment.barrierLimit(s, side),
    })
    this._target = {
      position: this.player.model.group.position,
      quaternion: this.player.model.group.quaternion,
      speed: 0,
      telemetry: this.player.vehicle.telemetry,
      driver: this.player.model.driver,
    }
    this.rig.follow(this._target)

    this.hud = this.ui.createHud({ circuit: this.circuit })
    this.hud.resize(width, height, Math.min(window.devicePixelRatio || 1, 2))

    this.particles = new Particles(this.scene)
    this.particles.wet = this.weather.isWet
    this.particles.setViewport(height, this.camera.fov)
    this.audio = new EngineAudio()
    this.audio.attachPlayer(this.player.vehicle)

    // Audio needs the world to spatialise opponents, occlude behind stands and pick the camera mix; everything it reads is read-only.
    this.audio.attachWorld({
      camera: this.camera,
      rig: this.rig,
      field: { cars: this.field.activeCars },
      circuit: this.circuit,
      environment: this.environment,
    })

    this.session = new RaceSession({
      circuit: this.circuit,
      cars: this.field.cars,
      totalLaps: this.opts.laps ?? 12,
      playerIndex: 0,
      engine: this,
      onClassified: () => this.ui.onSessionEnd(),
    })
    this.session._bindEngine()

    await this.ui.loadingStep('loadingPostFX')
    this.postfx = new NodePostFX(
      renderer,
      this.scene,
      this.camera,
      this.quality,
    )
    this.postfx.setAntiAliasing(config?.antiAliasing ?? 'auto')
    this.postfx.rainGrade = this.weather.isWet
    this.postfx.overcastGrade = this.weather.id === 'overcast'
    this.particles.attachRenderer(this.renderer, this.camera)
    await this.ui.loadingStep('loadingSession')
    if (config) this.session.beginConfiguredSession(config)
    else this.session.beginSession('race', { formation: false })
    applyDebugFlags(this)

    this._bindEvents()
    // Sync renderer, camera, postFX and HUD if the window was resized while loading.
    this.resize()

    this.field.syncModels()
    this._target.speed = this.player.vehicle.speed
    this._target.formation = this.session.phase === 'formation'
    this.rig.snap()
    this.rig.update(FIXED_DT)
    await this.settle((step) => this.ui.loadingStep(step))

    this.ui.attachSession(this.session)
    this.ready = true
    return this
  }

  private gridForDriver(driver: number): GridEntry[] {
    const grid = fullGrid()
    ;[grid[0], grid[driver]] = [grid[driver], grid[0]]
    return grid
  }

  private attachBodyRain(car: OpponentCar): void {
    // Stagger the drops on adjacent cars and keep the flow across LOD changes.
    const flow = (this.rainFlows[car.index] ??= new THREE.Vector3(
      car.index * 13.73,
      -1,
      1,
    ))
    const bindings: NonNullable<ReturnType<typeof this.nodeBodyRain.get>> = []
    const bind = (mesh: THREE.Mesh, wet: THREE.Material | THREE.Material[]) => {
      bindings.push({ mesh, dry: mesh.material, wet })
      if (this.weather.isWet) mesh.material = wet
    }
    if (car === this.player) {
      const hands: THREE.Mesh<THREE.BufferGeometry, THREE.Material> =
        car.model.driver.hands
      if (hands.material instanceof THREE.MeshStandardMaterial) {
        const material = createNodeBodyRain(hands.material, flow, true)
        car.model.materials.extra.push(material)
        bind(hands, material)
      }
    }
    for (const model of [car.model, car.model.far]) {
      if (!model) continue
      const materials = model.materials
      const sources = [
        materials.paint,
        materials.paintSecondary,
        materials.accent,
        materials.carbon,
        materials.carbonMatte,
        materials.cockpitTrim,
      ]
      const replacements = new Map<THREE.Material, THREE.Material>()
      for (const source of new Set(sources)) {
        const material = createNodeBodyRain(source, flow)
        replacements.set(source, material)
        materials.extra.push(material)
      }
      model.group.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        const dry = object.material
        if (Array.isArray(dry)) {
          if (dry.some((source) => replacements.has(source)))
            bind(
              object,
              dry.map((source) => replacements.get(source) ?? source),
            )
        } else {
          const wet = replacements.get(dry)
          if (wet) bind(object, wet)
        }
      })
    }
    if (bindings.length) this.nodeBodyRain.set(car, bindings)
  }

  async configureGrid(driver: number, livery: number): Promise<void> {
    await prewarmPlayerLivery(driver, livery)
    this.lifetime.signal.throwIfAborted()
    const grid = this.gridForDriver(driver)
    for (const [i, entry] of grid.entries()) {
      const car = this.field.cars[i]
      if (
        car.entry.index === entry.index &&
        (i !== 0 || this.selectedLivery === livery)
      )
        continue
      const model = this.field.createModel(entry, i, livery)

      car.model.group.removeFromParent()
      car.model.dispose()
      car.entry = entry
      car.model = model
      this.attachBodyRain(car)
      this.scene.add(model.group)

      if (car.ai) {
        car.ai = this.field.createAi(car.vehicle, entry, i, grid.length)
      }
    }
    this.entries = grid
    this.selectedLivery = livery
    this._target.position = this.player.model.group.position
    this._target.quaternion = this.player.model.group.quaternion
    this._target.driver = this.player.model.driver
    this._camCut = true
  }

  _bindEvents(): void {
    window.addEventListener('resize', this._onResize)
    this.resizeObserver = new ResizeObserver(this._onResize)
    this.resizeObserver.observe(this.container)

    this.input.on('camera', () => {
      if (this.frozen) return
      if (this.session.difficulty === 'auto') {
        // Spectator cycle: auto-director -> each fixed view -> auto-director.
        if (this._autoCam) {
          this._autoCam = false
          this.rig.setMode('highChase')
        } else if (this.rig.mode === 'bumper') {
          this._autoCam = true
          this._autoCamTimer = 0
        } else {
          this.rig.cycleMode()
        }
      } else {
        this.rig.cycleMode()
      }
      this._camCut = true
    })
    this.input.on('reset', () => {
      const v = this.player.vehicle
      v.reset({
        s: v.trackS,
        lateral: this.circuit.racingLineOffset(v.trackS),
        speed: Math.min(v.speed, 40),
      })
      this.rig.snap()
      this._camCut = true
      this.particles.reset()
      // A reset hands the gearbox back to the auto box so the driver is never left holding a manually selected gear.
    })
    const kick = () => {
      if (!this.frozen) void this.audio.resume()
    }
    window.addEventListener('pointerdown', kick, {
      once: true,
      signal: this.lifetime.signal,
    })
    window.addEventListener('keydown', kick, {
      once: true,
      signal: this.lifetime.signal,
    })
  }

  private quality: QualityTier = DEFAULT_QUALITY
  private ultraResolutionScale = 1
  private ultraResolutionTime = 0
  private ultraResolutionFrames = 0
  private resolutionGoodWindows = 0
  private resolutionCeiling = 1
  private resolutionProbing = false

  get resolutionScale(): number {
    return this.ultraResolutionScale
  }

  get qualityTier(): QualityTier {
    return this.quality
  }

  private renderRatio(width: number, height: number) {
    const { ratio, pixels } = QUALITY[this.quality]
    const ratioLimit = Math.min(
      window.devicePixelRatio || 1,
      this.opts.maxPixelRatio ?? 2,
      ratio,
      Math.sqrt(pixels / (width * height)),
    )
    return ratioLimit * this.ultraResolutionScale
  }

  private _probeExcludeObjects(): THREE.Object3D[] {
    return [
      this.drivingGuide,
      ...(this.field ? this.field.cars.map((c) => c.model.group) : []),
    ]
  }

  private async _rebakeStaticLighting(): Promise<void> {
    const gen = ++this._bakeGen
    const stale = () => gen !== this._bakeGen || this.lifetime.signal.aborted
    if (stale()) return
    this.lighting.externalEnvironment = null
    const fallbackEnv = this.lighting.refreshEnvironment()
    if (this.trackProbes && this.field) {
      await this.trackProbes.bake(
        this.scene,
        this.quality,
        this.weather.id,
        fallbackEnv,
        {
          prepareViewAt: (pos) => this._prepareWorldLodAt(pos),
          restoreView: () => this._updateWorldLod(),
          excludeObjects: this._probeExcludeObjects(),
          isStale: stale,
          reuseShadows: (capture) => this.lighting.reuseShadowsDuring(capture),
        },
      )
      if (stale()) return
      this.lighting.externalEnvironment = this.trackProbes.texture
      this._updateWorldLod()
      this.trackProbes.update(this.player.vehicle.trackS, true)
    }
  }

  setWeather(weather: WeatherId): void {
    this.weather.apply(weather)
    for (const car of this.field?.cars ?? []) {
      for (const { mesh, dry, wet } of this.nodeBodyRain.get(car) ?? []) {
        mesh.material = this.weather.isWet ? wet : dry
      }
    }
    if (this.environment)
      this.environment.dryWeatherSpectators.visible = !this.weather.isWet
    this.lighting._rescueKey()
    this.trackProbes?.setWeather(this.weather.id)
    this.sky.time = Math.random() * 18000
    this.sky.update(0)
    this._bakePanoramas()
    this._syncFog()
    void this._rebakeStaticLighting()
    if (this.particles) this.particles.wet = this.weather.isWet
    if (this.postfx) {
      this.postfx.rainGrade = this.weather.isWet
      this.postfx.overcastGrade = this.weather.id === 'overcast'
    }
  }

  private _syncFog(): void {
    if (!this.fog) return
    this.weather.fogColor(this.fog.color)
    const sunUp = clamp(this.sky.sunDirection.y, 0, 1)
    this.fog.density = this.weather.fogDensity(sunUp, this._fogK ?? 1)
  }

  /** Re-bake both sky panoramas for the current weather; `seed` re-rolls the ridgeline. */
  private _bakePanoramas(seed?: number): void {
    if (this.skyPanorama?.mesh.visible) this.skyPanorama.bake(this.renderer)
    this.mountainPanorama?.bake(this.renderer, {
      ...MOUNTAIN_BY_WEATHER[this.weather.id],
      aerialBrightness: this.lighting.aerialBrightness,
      seed,
    })
  }

  setAntiAliasing(mode: AntiAliasing): void {
    this.postfx.setAntiAliasing(mode)
  }

  setQuality(name: QualityTier): void {
    if (name !== this.quality) {
      this.ultraResolutionScale = 1
      this.ultraResolutionTime = 0
      this.ultraResolutionFrames = 0
      this.resolutionGoodWindows = 0
      this.resolutionCeiling = 1
      this.resolutionProbing = false
    }
    this.quality = name
    this.lighting.setReducedDetail(name === 'ultra')
    this.postfx.setQuality(name)
    this.resize()
  }

  private adjustUltraResolution(dt: number): void {
    this.ultraResolutionTime += dt
    this.ultraResolutionFrames++
    if (this.ultraResolutionTime < 3) return

    const fps = this.ultraResolutionFrames / this.ultraResolutionTime
    this.ultraResolutionTime = 0
    this.ultraResolutionFrames = 0
    const floor = this.quality === 'ultra' ? 0.75 : 0.7
    const scale = this.ultraResolutionScale
    // Leave room for normal frame pacing variation on a 60 Hz display.
    if (fps < 58.5) {
      this.resolutionGoodWindows = 0
      if (scale <= floor) return
      // A step up that immediately fails marks that level as unaffordable.
      if (this.resolutionProbing)
        this.resolutionCeiling = Math.max(floor, scale - RESOLUTION_STEP)
      this.resolutionProbing = false
      this.setResolutionScale(Math.max(floor, scale - RESOLUTION_STEP))
      return
    }
    this.resolutionProbing = false
    if (scale >= this.resolutionCeiling) return
    // Recover only after sustained headroom so a loading hitch cannot pin the scale low.
    if (++this.resolutionGoodWindows < 2) return
    this.resolutionGoodWindows = 0
    this.resolutionProbing = true
    this.setResolutionScale(
      Math.min(this.resolutionCeiling, scale + RESOLUTION_STEP),
    )
  }

  private setResolutionScale(scale: number): void {
    // Round to the step grid so float drift never produces a new render-target size.
    this.ultraResolutionScale =
      Math.round(scale / RESOLUTION_STEP) * RESOLUTION_STEP
    this.resize()
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth
    const h = this.container.clientHeight || window.innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.renderRatio(w, h))
    this.renderer.setSize(w, h, false)

    this.particles.setViewport(h, this.camera.fov)
    this.hud.resize(w, h, Math.min(window.devicePixelRatio || 1, 2))
  }

  step(dt: number): void {
    const t0 = performance.now()

    this.field.savePoses()
    const player = this.player.vehicle
    this.input.update(dt, player.speed)

    // The session owns the grid until lights out; keep polling input so held pedals work on release.
    const staged = this.session.staging
    if (!staged && !this.player.ai) {
      const s = this.input.state

      player.setPlayerControls(
        {
          steer: s.steer,
          throttle: s.throttle,
          brake: s.brake,
          drs: s.drs,
          ers: s.ers,
        },
        dt,
        s.brakeHeld,
      )
      player.drsActive = s.drs && player.drsAvailable
    }

    this.input.endFrame()

    if (!staged) {
      applyWakes(this.field.activeCars, this.circuit)
      this.field.update(dt)
      this.audio.playImpact(this.field.playerImpactSpeed)
    }
    const { lights, phase } = this.session
    this.session.update(dt)
    if (this.session.phase === 'countdown' && this.session.lights > lights) {
      this.audio.playStartSignal(false)
    } else if (phase === 'countdown' && this.session.phase === 'green') {
      this.audio.playStartSignal(true)
    }

    for (const c of this.field.activeCars)
      this.particles.driveFromCar(c, dt, this.circuit)
    this.particles.update(dt)

    this.stats.simMs = performance.now() - t0
  }

  /** Per-frame visuals only (interpolation-friendly, no physics). */
  updateVisuals(dt: number, alpha = 1): void {
    const player = this.player.vehicle

    this.field.syncModelTransforms(alpha)
    if (!this.frozen) {
      this.sky.update(dt)
      this.environment.update(dt)
    }

    // ORDER IS LOAD BEARING: `lighting.update()` fits shadow cascades to the camera frustum, so it must run after `rig.update()` moves the camera. Otherwise cascades fit last frame's view — ~1.5 m behind the car at racing pace.
    const rear = !this.frozen && this.input.state.lookBack
    if (this.rig.lookBack !== rear) this._camCut = true
    this.rig.lookBack = rear
    this._target.formation = this.session.phase === 'formation'
    this._target.speed = THREE.MathUtils.lerp(
      this.player.previousSpeed,
      player.speed,
      alpha,
    )
    const diff = this.session.difficulty
    this.drivingGuide.visible =
      !rear &&
      this.session.sessionType === 'race' &&
      this.session.phase !== 'finished' &&
      (diff === 'rookie' || diff === 'amateur')
    if (this.drivingGuide.visible) {
      const model = this.player.model.group
      const sample = this.circuit.sampleAt(player.trackS)
      const visualOffset = _tmp.subVectors(model.position, player.position)
      this.drivingGuide.update(
        player.trackS + visualOffset.dot(sample.tangent),
        this._target.speed,
        this.weather.isWet,
      )
    }
    if (diff !== this._prevDifficulty) {
      if (diff === 'auto') {
        // Remember the player's normal camera before auto watch takes over.
        if (!LOW_DIRECTOR_MODES.has(this.rig.mode)) {
          this._savedCamMode = this.rig.mode
        }
        // Entering auto watch defaults to the auto-director view.
        this._autoCam = true
      } else if (this._prevDifficulty === 'auto') {
        // Restore the normal camera so auto watch views never leak into a race.
        this._autoCam = false
        this.rig.setMode(this._savedCamMode, true)
        this._camCut = true
      } else {
        this._autoCam = false
      }
      this._autoCamTimer = 0
      this._prevDifficulty = diff
    }
    if (this._autoCam && !this.frozen) {
      this._autoCamTimer -= dt
      if (this._autoCamTimer <= 0) this._switchAutoCam()
    }
    this.rig.update(dt)
    if (
      this._autoCam &&
      !this.frozen &&
      this._isCameraObstructed(this.camera.position)
    ) {
      this._switchAutoCam()
      this.rig.update(dt)
      // If the new angle is also obstructed, fall back to a safe chase view.
      if (this._isCameraObstructed(this.camera.position)) {
        this.rig.setMode('chase', true)
        this._camCut = true
        this.rig.update(dt)
      }
    }

    // Track the rig's live focus distance or a rig-driven DOF subject drifts out of focus; `postfx.render` re-derives CoC every frame.
    if (this.postfx.settings.dof.enabled && this.rig.focusDistance > 0.1) {
      this.postfx.settings.dof.focus = this.rig.focusDistance
    }

    // Point sprites are sized in metres, so they must track the live FOV.
    this.particles.setViewport(
      this.renderer.domElement.height / this.renderer.getPixelRatio(),
      this.camera.fov,
    )
    // `project()` and the shadow cascade fit read `matrixWorldInverse`, which three only refreshes during render; without this they lag the camera by a frame.
    this.camera.updateMatrixWorld(true)
    this.environment.shortGrass?.update(this.camera.position)

    // Car LOD is the largest frame-budget item: it must run after the camera is final (the tier is a pixel size) and before shadow cascades are fitted.
    this.carLod.update(
      this.field.activeCars,
      this.camera,
      this.renderer.domElement.height / this.renderer.getPixelRatio(),
      this.lodEnabled,
      this.quality === 'ultra' ? 0.45 : 1,
    )
    this.field.syncModelParts(alpha)

    // A hard cut (restage or rig.snap) teleports the camera while motion blur still describes the old view; detect it from camera displacement.
    const camMove = _camVel
      .subVectors(this.camera.position, this._prevCamPos)
      .length()
    const cut = this._camCut || camMove > Math.max(6, player.speed * dt * 6)
    this._prevCamPos.copy(this.camera.position)
    this._camCut = false
    if (cut) {
      this.postfx.resetHistory()
      _camVel.set(0, 0, 0)
    } else {
      _camVel.divideScalar(Math.max(dt, 1e-4))
    }

    this.lighting.update(dt, player.position)

    this.trackProbes?.update(player.trackS)
    this._updateWorldLod()
    if (!this.frozen) this.weather.update(dt)

    const sunUp = clamp(this.sky.sunDirection.y, 0, 1)
    this._syncFog()

    const fwd = this.camera.getWorldDirection(_fwd)
    const sunWorld = _tmp
      .copy(this.sky.sunDirection)
      .multiplyScalar(3000)
      .add(this.camera.position)
    const ndc = sunWorld.project(this.camera)
    const inFront = ndc.z < 1 && Math.abs(ndc.x) < 1.4 && Math.abs(ndc.y) < 1.4
    const facing = this.sky.sunDirection.dot(fwd)
    this.postfx.setSunScreen(
      ndc.x * 0.5 + 0.5,
      ndc.y * 0.5 + 0.5,
      inFront && facing > 0.1
        ? clamp(facing, 0, 1) *
            clamp(sunUp * 3, 0, 1) *
            this.weather.sunGlareScale
        : 0,
    )

    // Motion blur follows the camera, not the car: radial blur comes from camera forward speed, while the velocity buffer handles the cars' own motion.
    const along = Math.max(0, _camVel.dot(fwd))
    const onboard = ONBOARD_MODES.has(this.rig.mode)
    // Onboard shots use a longer shutter (0.30 s, 8 px) than the default 0.1 s / 4 px so the tarmac dissolves like an onboard camera without stacking radial blur onto the sprites' baked streaks.
    this.postfx.setShutter(onboard ? 0.3 : 0.1, onboard ? 8 : 4)
    this.postfx.setMotionBlur(
      clamp(along / 105, 0, 1) * (this.rig.mode === 'cockpit' ? 1.0 : 0.8),
    )
    if (along > 2) {
      const vp = _tmp
        .copy(this.camera.position)
        .addScaledVector(_camVel, 400 / along)
        .project(this.camera)
      this.postfx.setBlurCenter(
        clamp(vp.x, -1.6, 1.6) * 0.5 + 0.5,
        clamp(vp.y, -1.6, 1.6) * 0.5 + 0.5,
      )
    } else {
      this.postfx.setBlurCenter(0.5, 0.5)
    }

    if (this.hud.visible) {
      this.hud.render({
        dt,
        telemetry: player.telemetry,
        race: this.session.snapshot(0, this.hudRows),
        cars: this.session.carDots(this.hudDots),
        playerIndex: 0,
        banner: null,
        flag: this.session.flag,
      })
    }

    if (!this.frozen) this.audio.update(dt)
  }

  /** Use the nearest edge of each static cell to keep close objects detailed. */
  _switchAutoCam(): void {
    this._autoCamTimer = 4 + Math.random() * 5
    const modes = AUTO_CAM_MODES.filter((m) => m !== this.rig.mode)
    this.rig.setMode(modes[random(0, modes.length - 1)], true)
    this._camCut = true
  }

  _isCameraObstructed(pos: THREE.Vector3): boolean {
    if (!LOW_DIRECTOR_MODES.has(this.rig.mode)) return false
    if (this.environment.barrierContacts.intersects(pos.x, pos.z, 0.5)) {
      return true
    }
    for (const car of this.field.activeCars) {
      if (car === this.player) continue
      const group = car.model.group
      _tmp
        .subVectors(pos, group.position)
        .applyQuaternion(_camInvQ.copy(group.quaternion).invert())
      if (
        Math.abs(_tmp.x) <= 1.35 &&
        Math.abs(_tmp.z) <= 3.2 &&
        _tmp.y >= -0.15 &&
        _tmp.y <= 1.45
      ) {
        return true
      }
    }
    return false
  }

  /** Stage static world chunk visibility and LOD for omnidirectional probe capture at `origin`. */
  private _prepareWorldLodAt(origin: THREE.Vector3): void {
    const chunks = this._worldChunks
    if (!chunks || !chunks.length) return
    const scale = Math.max(1, QUALITY[this.quality].sceneryScale)
    const halfProjectionY = 0.5
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]
      const centerDistance = c.sphere.center.distanceTo(origin)
      const distance = Math.max(0, centerDistance - c.sphere.radius)
      if (c.fadeDepth) {
        c.mesh.visible = distance < c.fadeDepth + CHUNK_PAD
        continue
      }
      if (c.range !== Infinity) {
        c.mesh.visible = distance < c.range * scale * 1.15
      }
      if (c.lod && c.mesh.visible) {
        updateSceneryLevel(
          c.mesh,
          c.lod,
          c.lod.projected
            ? centerDistance - c.sphere.radius * 0.5
            : distance / scale,
          halfProjectionY,
        )
      }
    }
  }

  _updateWorldLod(): void {
    const chunks = this._worldChunks
    if (!chunks || !chunks.length) return
    const p = this.camera.position
    const scale =
      Math.max(1, 55 / this.camera.fov) * QUALITY[this.quality].sceneryScale
    const halfProjectionY = this.camera.projectionMatrix.elements[5] * 0.5
    const reduceWetDistance = this.quality === 'ultra' && this.weather.isWet
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]
      if (c.fadeDepth) {
        const center = _tmp
          .copy(c.sphere.center)
          .applyMatrix4(this.camera.matrixWorldInverse)
        c.mesh.visible = -center.z - c.sphere.radius < c.fadeDepth + CHUNK_PAD
        continue
      }
      const centerDistance = c.sphere.center.distanceTo(p)
      const distance = Math.max(0, centerDistance - c.sphere.radius)
      const distanceScale = reduceWetDistance
        ? 1 - 0.25 * clamp((distance - 65) / 100, 0, 1)
        : 1
      if (c.range !== Infinity) {
        c.mesh.visible =
          distance <
          c.range * scale * distanceScale * (c.mesh.visible ? 1.05 : 0.95)
      }
      if (c.lod && c.mesh.visible)
        updateSceneryLevel(
          c.mesh,
          c.lod,
          // Estimate coverage in the nearer half of the batch. The sphere's
          // front edge can sit much closer than almost all its trees.
          c.lod.projected
            ? centerDistance - c.sphere.radius * 0.5
            : distance / (scale * distanceScale),
          halfProjectionY,
        )
    }
  }

  private renderReflection(
    camera: THREE.PerspectiveCamera,
    resolutionScale: number,
    chunks: readonly WorldChunk<SceneryLevels>[],
  ): void {
    const reduced = this.reflectionLodChanges
    const zoom = Math.max(1, 55 / this.camera.fov)
    // Use the existing scenery LODs at the projected size in the reflected image.
    const scale = resolutionScale * zoom
    const halfProjectionY =
      camera.projectionMatrix.elements[5] * 0.5 * resolutionScale
    try {
      for (const { mesh, lod, sphere } of chunks) {
        if (!lod || !mesh.visible) continue
        const centerDistance = sphere.center.distanceTo(camera.position)
        const distance = centerDistance - sphere.radius
        const level = Math.max(
          lod.level,
          sceneryLevelAtDistance(
            lod,
            lod.projected
              ? centerDistance - sphere.radius * 0.5
              : distance / scale,
            halfProjectionY,
            0,
          ),
        )
        if (level === lod.level) continue
        reduced.push({ mesh, geometry: mesh.geometry, material: mesh.material })
        applySceneryLevel(mesh, lod, level)
      }
      this.renderer.render(this.scene, camera)
    } finally {
      for (const { mesh, geometry, material } of reduced) {
        mesh.geometry = geometry
        mesh.material = material
      }
      reduced.length = 0
    }
  }

  private updateRoadMirror(): void {
    if (!this.nodeRoadMirror) return
    const { mirror, ready, exclusions } = this.nodeRoadMirror
    ready.value = 0
    if (!this.weather.isWet || !this.lighting.shadowsReady) return
    mirror.scale = this.quality === 'low' ? 0.35 : 0.5
    const resolution = this.renderer.getDrawingBufferSize(this.reflectionSize)
    this.scene.traverseVisible((object) => {
      if (excludeFromMirror(object)) exclusions.push(object)
    })
    try {
      ready.value = Number(
        mirror.render(
          this.renderer,
          this.camera,
          this.camera.projectionMatrix,
          resolution.x,
          resolution.y,
          exclusions,
        ),
      )
    } finally {
      exclusions.length = 0
    }
  }

  private updateMirrors(): void {
    const model = this.player.model
    const glass = model.materials.glass
    const active =
      this.rig.mode === 'cockpit' &&
      !this.rig.lookBack &&
      !(this.quality === 'ultra' && this.weather.isWet)
    if (!active) {
      if (glass.emissiveMap) {
        glass.emissiveMap = null
        glass.emissive.setHex(0)
        glass.envMapIntensity = 1
        glass.needsUpdate = true
      }
      return
    }
    // Auxiliary views reuse the main pass's shadow maps after a quality change.
    if (!this.lighting.shadowsReady) return
    const stride = this.quality === 'ultra' ? 4 : 2
    if (glass.emissiveMap && this.frame % stride) return

    if (!this.mirrorTarget) {
      this.mirrorTarget = new THREE.RenderTarget(576, 96, {
        type: THREE.HalfFloatType,
      })
      const { texture } = this.mirrorTarget
      texture.name = 'Cockpit mirror'
      // The mirror mesh uses V=1 at the top, while node render targets use V=0.
      texture.repeat.y = -1
      texture.offset.y = 1
    }
    const target = this.mirrorTarget
    const camera = this.mirrorCamera
    const car = model.group
    camera.position
      .set(0, 0.94, 3.05)
      .applyQuaternion(car.quaternion)
      .add(car.position)
    camera.rotation.set(-0.04, Math.PI, 0, 'YXZ')
    camera.quaternion.premultiply(car.quaternion)

    // Keep the glass out of its own render target and reuse the main shadows.
    const visor = this.rig.interior?.visor
    const visorVisible = visor?.visible
    const carVisible = car.visible
    const renderer = this.renderer
    const previous = renderer.getRenderTarget()
    try {
      car.visible = false
      if (visor) visor.visible = false
      renderer.setRenderTarget(target)
      this.lighting.reuseShadowsDuring(() =>
        this.renderReflection(
          camera,
          target.height / renderer.domElement.height,
          this.reflectionLodChunks,
        ),
      )
    } finally {
      renderer.setRenderTarget(previous)
      car.visible = carVisible
      if (visor) visor.visible = !!visorVisible
    }
    if (!glass.emissiveMap) {
      glass.emissiveMap = target.texture
      glass.emissive.setRGB(0.64, 0.64, 0.64)
      glass.envMapIntensity = 0.05
      glass.needsUpdate = true
    }
  }

  render(dt: number): void {
    const t0 = performance.now()
    this.gpuProfile?.beginFrame()
    this.renderer.info.reset()
    const cockpit = this.rig.mode === 'cockpit' && !this.rig.lookBack
    for (const car of this.field.activeCars) {
      // All three arrays share one material per LOD. The spray halo reads
      // this same visibility flag before rendering.
      const age = car.vehicle.rearWarningAge
      const lit = this.weather.isWet || (age >= 0 && age % 0.4 < 0.2)
      car.model.materials.rainLight.visible = lit
      if (car.model.far) car.model.far.materials.rainLight.visible = lit
      const flow = this.rainFlows[car.index]
      flow.z = cockpit && car === this.player ? 0 : 1
      const speed = car === this.player ? this._target.speed : car.vehicle.speed
      flow.y = this.weather.isWet ? clamp(speed / 75, 0, 1) : -1
      if (this.weather.isWet) flow.x += dt * (0.75 + flow.y * 0.95)
    }
    this.updateMirrors()
    this.updateRoadMirror()
    this.weather.beforeRender(this.renderer, dt)
    this.postfx.render()
    this.stats.drawCalls = this.renderer.info.render.drawCalls
    this.stats.triangles = this.renderer.info.render.triangles
    this.stats.renderMs = performance.now() - t0
    this.gpuProfile?.endFrame(
      this.stats.renderMs,
      this.stats.drawCalls,
      this.stats.triangles,
    )
    const t = this.carLod.tiers
    this.stats.carLod[0] = t[0]
    this.stats.carLod[1] = t[1]
    this.stats.carLod[2] = t[2]
    this.stats.carLod[3] = t[3]
    this.stats.carsOffscreen = this.carLod.offscreen
  }

  start(): void {
    if (this.running || this.lifetime.signal.aborted) return
    this.running = true
    this.ultraResolutionTime = 0
    this.ultraResolutionFrames = 0
    if (this.audio.ctx) void this.audio.resume()
    this.lastTime = performance.now()
    const loop = (now: number): void => {
      if (!this.running) return

      this._raf = requestAnimationFrame(loop)
      // rAF's `now` and `performance.now()` at start() can disagree by a frame after a resume, producing a negative dt.
      let dt = (now - this.lastTime) / 1000
      this.lastTime = now
      if (dt > 0 && dt < 0.25 && !document.hidden)
        this.adjustUltraResolution(dt)
      if (!(dt > 0)) dt = FIXED_DT
      if (dt > 0.25) dt = 0.25

      const times = this.frameTimes
      const slot = this.frameCount++ % times.length
      this.frameTimeSum += dt - times[slot]
      times[slot] = dt
      this.stats.fps =
        Math.min(this.frameCount, times.length) / this.frameTimeSum

      const prevAcc = this.accumulator
      this.accumulator = Math.min(this.accumulator + dt, 5 * FIXED_DT)
      const simDt = this.accumulator - prevAcc
      let steps = 0
      while (this.accumulator >= FIXED_DT && steps < 5) {
        if (!this.frozen) this.step(FIXED_DT)
        this.accumulator -= FIXED_DT
        steps++
      }
      const interpolate =
        !this.frozen &&
        this.session.phase !== 'grid' &&
        this.session.phase !== 'countdown'
      this.updateVisuals(
        simDt > 0 ? simDt : dt,
        interpolate ? this.accumulator / FIXED_DT : 1,
      )
      this.render(dt)
      this.frame++
    }
    this._raf = requestAnimationFrame(loop)
  }

  pause(): void {
    this.running = false
    if (this._raf) cancelAnimationFrame(this._raf)
    this._raf = null
    this.audio.suspend()
  }

  get fps(): number {
    return this.stats.fps
  }

  /** Reset frame state and draw the newly staged session before revealing the canvas. */
  prepareSessionFrame(): void {
    this.accumulator = 0
    this._camCut = true
    this.field.syncModels()
    this._target.speed = this.player.vehicle.speed
    this._target.formation = this.session.phase === 'formation'
    this.rig.snap()
    this.updateVisuals(FIXED_DT, 1)
    this.render(FIXED_DT)
  }

  /** Await pending pre-bakes, environment probes and shader compilation. */
  async settle(step?: (message: string) => Promise<void>): Promise<void> {
    this.lifetime.signal.throwIfAborted()
    this.lighting.update(0, this.player.vehicle.position)
    const fallbackEnv = this.lighting.envRT?.texture ?? null

    await step?.('loadingShaders')
    // Warm-up passes render the near models.
    this.carLod.forceFull(this.field.activeCars)
    // The WebGL 2 backend polls parallel shader compilation from animation
    // frames. Its shaders warm up in the render passes below.
    if (this.renderer.coordinateSystem === THREE.WebGPUCoordinateSystem) {
      await this.postfx.compileScene()
    }
    if (this.lighting.sun.castShadow) await step?.('bakingStaticShadows')
    this.lifetime.signal.throwIfAborted()
    // Initialize the main shadow maps before the reflection probes capture the world.
    this.postfx.render()
    if (this.trackProbes) {
      await step?.('bakingEnvironmentProbes')
      this.lifetime.signal.throwIfAborted()
      await this.trackProbes.bake(
        this.scene,
        this.quality,
        this.weather.id,
        fallbackEnv,
        {
          prepareViewAt: (pos) => this._prepareWorldLodAt(pos),
          restoreView: () => this._updateWorldLod(),
          excludeObjects: this._probeExcludeObjects(),
          isStale: () => this.lifetime.signal.aborted,
          reuseShadows: (capture) => this.lighting.reuseShadowsDuring(capture),

          onProgress: step
            ? (done, total) => this.ui.loadingProgress(done, total)
            : undefined,
        },
      )
      this.lifetime.signal.throwIfAborted()
      this.lighting.externalEnvironment = this.trackProbes.texture
      this._updateWorldLod()
      this.trackProbes.update(this.player.vehicle.trackS, true)
    }

    await step?.('loadingWarmup')
    this.lifetime.signal.throwIfAborted()
    this.render(0)
    await sleep(0)
  }

  dispose(opts?: { keepUI?: boolean }): void {
    if (this.lifetime.signal.aborted) return
    this.pause()
    this.ready = false
    this.lifetime.abort()
    if (window.FORMULA_ENGINE === this) delete window.FORMULA_ENGINE
    this.mirrorTarget?.dispose()
    this.rig.dispose()
    window.removeEventListener('resize', this._onResize)
    this.resizeObserver?.disconnect()
    this.input.dispose()
    this.hud.dispose()
    if (!opts?.keepUI) this.ui.destroy()
    this.particles.dispose()
    this.drivingGuide.dispose()
    this.audio.dispose()
    this.field.dispose()
    this.trackProbes?.dispose()

    this.environment?.dispose()
    this.postfx.dispose()
    this.weather.dispose()
    this.lighting.dispose()
    this.mountainPanorama.dispose()
    this.skyPanorama.dispose()
    this.sky.dispose()
    this.renderer.domElement.remove()
    assets.dispose()
    this.renderer.dispose()
  }
}
