import * as THREE from 'three'
import clamp from 'licia/clamp'
import each from 'licia/each'
import random from 'licia/random'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import {
  BRICK_GRID,
  BRICK_SIZE,
  FIELD_BLOCKS,
  FIELD_SIZE,
  HALF_FIELD,
  STEEL_GRID,
  STEEL_SIZE,
} from './constants'
import type { Battlefield } from './battlefield'
import { BrickDebrisSystem } from './brickDebris'
import { ExplosionSystem } from './explosionFx'
import { createGradePass } from './grade'
import { augmentWetConcrete, createWetGroundSystem } from './puddles'
import type { WetGroundSystem } from './puddles'
import { createSea, DECK_CLEARANCE, ISLAND_TOP_Y } from './sea'
import type { SeaSystem } from './sea'
import { createSkyDome } from './sky'
import { StatisticsView, type StatisticsFrame } from './statisticsView'
import type { Bullet, Direction, PowerUp, Tank } from './types'
import {
  brickTintRgb,
  createBrickGeometry,
  createBrickMaps,
  createBrickMaterial,
  createBulletModel,
  createConcreteMaps,
  createConcreteMaterial,
  createCraterMaps,
  createCraterMaterial,
  createEagleModel,
  EAGLE_GLOW_ALIVE,
  buildSnowWallCells,
  createSnowGeometry,
  createSnowMaps,
  createSnowMaskTexture,
  createSnowMaterial,
  createPowerUpModel,
  createShieldModel,
  createSlabMaps,
  createSlabMaterial,
  createWorldUvRoundedBox,
  createSteelGeometry,
  createSteelMaps,
  createSteelMaterial,
  createTreeGeometry,
  createTreeMaterial,
  createRiverFloorMaterial,
  createRiverCurbGeometry,
  createRiverCurbMaterial,
  createRiverMaterial,
  RIVER_DEPTH,
  RIVER_WATER_OFFSET,
  powerUpFlashAmount,
  resolveBotPalette,
} from './models'
import {
  createTankModel,
  tankTrackHalfWidth,
  TANK_PALETTES,
  applyCamoMap,
  type TankPalette,
  type TankLevel,
} from 'tinker-share/models/tank'
import type { SnowMaps } from './models/snow'
import type { SurfaceMaps } from 'tinker-share/lib/texture'

/** Camera tilt away from a perfect top-down view, in radians. */
const CAMERA_TILT = (20 * Math.PI) / 180
const CAMERA_DISTANCE = 24

/** Extra room around the field so the border never touches the screen edge. */
const FIELD_PADDING = 0.7
/** Vertical margin so top/bottom also show beach + sea (not just left/right). */
const FIELD_PADDING_Y = 3.6

/** Open-sea extent beyond the steel quay — fills wide / tall viewports. */
const SEA_SIZE = 96
/** Half of the reference 3/16-cell bullet — centres the mesh on its hitbox. */
const BULLET_HALF = 3 / 32
/** How high a tank starts when materialising (then drops to the deck). */
const SPAWN_DROP_HEIGHT = 1.4
/** Fraction of spawnProgress spent flashing in mid-air before the fall. */
const SPAWN_FLASH_END = 0.22

/**
 * Rendering resolution is capped here — beyond 1.5x there is nothing to gain.
 * The GPU is the bottleneck (fill rate, not the CPU), and a 2x buffer renders
 * ~78% more fragments than a 1.5x one for no visible sharpness gain.
 */
const MAX_PIXEL_RATIO = 1.5
/**
 * Floor for the render resolution, as a fraction of the display's own.
 * On a 2x display this still keeps the buffer at ~1.05x, so the adaptive
 * system can shed pixels without ever going visibly soft.
 */
const MIN_RENDER_SCALE = 0.55
/** Small enough that a step is not visible, large enough to escape a bad state quickly. */
const PIXEL_RATIO_STEP = 0.15
/** Frame time (ms) that no longer fits in a single 60Hz vsync. */
const MISSED_VSYNC_MS = 20
/** Frame time (ms) that leaves room to spare — only then can we add pixels. */
const FRAME_HEADROOM_MS = 13.5
/** A one-second window keeps the reaction to a GPU slowdown responsive. */
const ADAPT_WINDOW = 60
/** Misses in a window that cost a step — one or two are just noise. */
const ADAPT_MISSED = 3
/** Frames to ignore before adapting — startup compiles shaders and uploads textures. */
const ADAPT_WARMUP_FRAMES = 30

interface MuzzleLocal {
  x: number
  y: number
  z: number
}

interface TankVisual {
  group: THREE.Group
  shield: THREE.Group
  level: TankLevel
  /** Body/light/dark meshes that flash for armor HP and power-up carriers. */
  tintMeshes: THREE.Mesh[]
  lastPaletteKey: string
  /** Gun tip in tank-local space (model faces +Z). */
  muzzleLocal: MuzzleLocal
}

/** Scorch scar left on the deck after a tank blows up. */
interface Crater {
  mesh: THREE.Mesh
  material: THREE.MeshStandardMaterial
  baseScaleX: number
  baseScaleZ: number
  age: number
  duration: number
}

interface MuzzleFlash {
  group: THREE.Group
  sparks: THREE.Mesh[]
  flash: THREE.Mesh
  age: number
  duration: number
}

/** How long a tank-kill crater lingers before fully fading (ms). */
const CRATER_DURATION = 7000
/** World size of the shared crater decal plane. */
const CRATER_SIZE = 1.15

/**
 * Muzzle flare and spark geometries are shared by every shot.
 *
 * They used to be built per shot and never released — each tank that fired
 * leaked a handful of BufferGeometries (and their GPU buffers) for the rest
 * of the session, so a long game got slower the longer it ran.
 */
const MUZZLE_CONE_GEOMETRY = new THREE.ConeGeometry(0.08, 0.18, 6)
const MUZZLE_SPARK_GEOMETRY = new THREE.BoxGeometry(0.035, 0.035, 0.05)
const BULLET_SPARK_FLASH_GEOMETRY = new THREE.SphereGeometry(0.045, 6, 5)
const BULLET_SPARK_GEOMETRY = new THREE.BoxGeometry(0.03, 0.03, 0.045)

interface PowerUpVisual {
  group: THREE.Group
  phase: number
}

function cellToWorld(x: number, y: number) {
  return { x: x - HALF_FIELD, z: y - HALF_FIELD }
}

function directionRotation(direction: Direction) {
  switch (direction) {
    case 'down':
      return 0
    case 'right':
      return Math.PI / 2
    case 'up':
      return Math.PI
    default:
      return -Math.PI / 2
  }
}

export class BattleScene {
  readonly scene = new THREE.Scene()
  readonly camera: THREE.OrthographicCamera
  private readonly renderer: THREE.WebGLRenderer
  private readonly composer: EffectComposer
  /** Grade + tone map + sRGB in a single full-screen pass. */
  private readonly gradePass: ReturnType<typeof createGradePass>
  private readonly riverWater = createRiverMaterial(
    new THREE.Vector3(11, 13, 7),
    FIELD_SIZE,
  )
  private readonly treeFoliage = createTreeMaterial()
  private sunPosition = new THREE.Vector3(11, 13, 7)
  private wetGround?: WetGroundSystem
  private sea?: SeaSystem
  private arenaConcrete?: SurfaceMaps
  private snowMaps?: SnowMaps
  private craterMaps?: SurfaceMaps
  private craterGeometry?: THREE.PlaneGeometry
  /** Island plateau height — all battlefield props sit on this. */
  private groundY = 0

  private brickMesh?: THREE.InstancedMesh
  private steelMesh?: THREE.InstancedMesh
  /** Continuous river water sheet (masked to river cells — no tile seams). */
  private riverMesh?: THREE.Mesh
  /** Full-field concrete slab under the deck — seals river holes so sand never shows. */
  private riverUnderlay?: THREE.Mesh
  private riverWallMesh?: THREE.InstancedMesh
  /** Continuous snow sheet masked to S cells (no tile seams). */
  private snowMesh?: THREE.Mesh
  private treeMesh?: THREE.InstancedMesh
  private eagleMesh?: THREE.Group
  private eagleGlow?: THREE.MeshStandardMaterial
  private eagleLight?: THREE.PointLight

  private readonly tankVisuals = new Map<number, TankVisual>()
  private readonly bulletVisuals = new Map<number, THREE.Group>()
  private readonly powerUpVisuals = new Map<number, PowerUpVisual>()
  private readonly craters: Crater[] = []
  private readonly muzzleFlashes: MuzzleFlash[] = []
  private brickDebris?: BrickDebrisSystem
  private explosionFx?: ExplosionSystem
  private readonly statisticsView = new StatisticsView()
  private readonly resizeObserver?: ResizeObserver

  private readonly hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0)
  private readonly matrix = new THREE.Matrix4()
  private readonly color = new THREE.Color()
  private readonly muzzleWorld = new THREE.Vector3()
  /** Orthographic zoom — 1 fits the whole field; higher = closer. */
  private viewZoom = 1
  /** Render resolution in device pixels per CSS pixel. */
  private renderRatio = this.deviceRatio()
  /** Frame counter — the adaptation ignores the first ADAPT_WARMUP_FRAMES. */
  private frames = 0
  /** Sampling window for the adaptive resolution. */
  private windowFrames = 0
  private windowMisses = 0
  private windowTime = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // Tone mapping happens in OutputPass after the saltline-style grade.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200)
    this.camera.position.set(
      0,
      CAMERA_DISTANCE * Math.cos(CAMERA_TILT),
      CAMERA_DISTANCE * Math.sin(CAMERA_TILT),
    )
    this.camera.lookAt(0, 0, 0)

    this.setupLights()
    this.buildGround()

    // Beauty (linear) → saltline grade, which also tone maps and encodes
    // sRGB — one full-screen pass instead of two.
    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.gradePass = createGradePass()
    this.composer.addPass(this.gradePass)

    this.resize()

    // The host app can resize the game container without firing a window
    // resize event, so watch the canvas box itself.
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    window.addEventListener('resize', () => this.resize())
  }

  /**
   * Saltline-inspired lighting: warm keyed sun, cool sky fill, soft contact
   * shadows — less flat ambient so materials read with real contrast.
   */
  private setupLights() {
    const haze = 0x9aabbc
    // Sky dome provides the backdrop (and puddle reflections); solid colour is fallback.
    this.scene.background = new THREE.Color(haze)
    this.scene.fog = new THREE.Fog(haze, 36, 90)

    this.scene.add(new THREE.AmbientLight(0xa8b8c8, 0.22))

    const hemisphere = new THREE.HemisphereLight(0xc8dcff, 0x3e3226, 0.62)
    this.scene.add(hemisphere)

    const sun = new THREE.DirectionalLight(0xffe2c0, 2.4)
    // Lower angle → longer cinematic shadows across the field.
    sun.position.copy(this.sunPosition)
    this.riverWater.uniforms.uSunDir.value.copy(this.sunPosition).normalize()
    this.scene.add(createSkyDome(this.sunPosition))
    sun.castShadow = true
    // The shadow camera spans the 13-cell field, so 1024 is still ~40
    // texels per cell — and it costs a quarter of the depth fill of 2048.
    sun.shadow.mapSize.set(1024, 1024)
    // Match saltline's soft-shadow bias / radius.
    sun.shadow.bias = -0.00012
    sun.shadow.normalBias = 0.025
    // Softer / lighter — tall border walls otherwise stamp a heavy band on the beach.
    sun.shadow.radius = 4.5
    sun.shadow.intensity = 0.52
    const shadowCamera = sun.shadow.camera
    const extent = FIELD_SIZE * 0.95
    shadowCamera.left = -extent
    shadowCamera.right = extent
    shadowCamera.top = extent
    shadowCamera.bottom = -extent
    shadowCamera.near = 1
    shadowCamera.far = 56
    shadowCamera.updateProjectionMatrix()
    this.scene.add(sun)
    this.scene.add(sun.target)

    const fill = new THREE.DirectionalLight(0xa8c4ff, 0.38)
    fill.position.set(-7, 9, -11)
    this.scene.add(fill)

    const rim = new THREE.DirectionalLight(0x7ea2ff, 0.48)
    rim.position.set(-11, 7, 5)
    this.scene.add(rim)
  }

  private buildGround() {
    // Saltline-style sea beyond the concrete quay; wet puddles only on the arena.
    const concrete = createConcreteMaps(512)
    this.arenaConcrete = concrete
    this.wetGround = createWetGroundSystem(FIELD_SIZE)

    // Outer face of the concrete border ring.
    const quayHalf = HALF_FIELD + 0.55
    this.sea = createSea({
      size: SEA_SIZE,
      quayHalf,
      sunDirection: this.sunPosition,
    })
    this.scene.add(this.sea.mesh)

    const sandTop = this.sea.islandTopY ?? ISLAND_TOP_Y
    // Deck sits clear of sand dunes so nothing bleeds through the concrete.
    this.groundY = sandTop + DECK_CLEARANCE
    this.ensureBrickDebris().setGroundY(this.groundY)
    this.ensureExplosionFx().setGroundY(this.groundY)

    const arenaMaterial = createConcreteMaterial(concrete, {
      repeat: 6,
      // Slightly lighter dry slab so dark wet basins read clearly.
      color: 0xd0d5dc,
      exclusive: true,
    })
    augmentWetConcrete(arenaMaterial, this.wetGround.uniforms)

    const arena = new THREE.Mesh(
      new THREE.PlaneGeometry(FIELD_SIZE, FIELD_SIZE),
      arenaMaterial,
    )
    arena.rotation.x = -Math.PI / 2
    arena.position.y = this.groundY + 0.01
    arena.receiveShadow = true
    this.scene.add(arena)

    this.buildBorderRail(this.groundY)
  }

  /** New random puddle layout for each stage / game start. */
  reshuffleWetGround() {
    this.wetGround?.reshuffle()
  }

  /**
   * Ironfrontier border, half-scale. Wall is centred near deck level (lower
   * half buried) so posts rise above the crown.
   */
  private buildBorderRail(islandY = ISLAND_TOP_Y) {
    // ironfrontier field ≈ 26; ours is 13 → scale 0.5.
    const s = 0.5
    const height = 2.6 * s
    // Thinner than the reference 1.5*s so the ring doesn't read as a bunker.
    const thick = 0.55
    const center = HALF_FIELD + thick / 2
    const longLen = FIELD_SIZE + thick * 2
    const shortLen = FIELD_SIZE
    const slab = createSlabMaps(512)
    const mat = createSlabMaterial(slab)

    // Same as ironfrontier: wall mesh centred near y=0 so ~half is buried.
    const wallY = islandY - 0.05 * s
    const segs: Array<[number, number, number, number]> = [
      [0, -center, longLen, thick],
      [0, center, longLen, thick],
      [-center, 0, thick, shortLen],
      [center, 0, thick, shortLen],
    ]
    const geos: THREE.BufferGeometry[] = []
    for (const [x, z, w, d] of segs) {
      const g = createWorldUvRoundedBox(w, height, d, 0.12 * s, 2)
      g.translate(x, wallY, z)
      geos.push(g)
    }
    const wall = new THREE.Mesh(mergeGeometries(geos)!, mat)
    wall.castShadow = true
    wall.receiveShadow = true
    this.scene.add(wall)
    for (const g of geos) g.dispose()

    // Posts span past the buried wall: deeper than the wall foot, taller than
    // the crown — so from outside they clearly run bottom-to-top.
    const postSize = Math.max(thick * 1.35, 0.72)
    const wallBottom = wallY - height / 2
    const wallTop = wallY + height / 2
    const postBottom = wallBottom - 0.08
    const postTop = wallTop + 0.22
    const postH = postTop - postBottom
    const postGeo = createWorldUvRoundedBox(
      postSize,
      postH,
      postSize,
      0.1 * s,
      2,
    )
    const posts = new THREE.InstancedMesh(postGeo, mat, 12)
    posts.castShadow = true
    posts.receiveShadow = true
    const mid = FIELD_SIZE * 0.35
    const postsXZ: Array<[number, number]> = [
      [-center, -center],
      [center, -center],
      [-center, center],
      [center, center],
      [-center, -mid],
      [center, -mid],
      [-center, mid],
      [center, mid],
      [-mid, -center],
      [mid, -center],
      [-mid, center],
      [mid, center],
    ]
    const postY = (postBottom + postTop) / 2
    let k = 0
    for (const [x, z] of postsXZ) {
      this.matrix.compose(
        new THREE.Vector3(x, postY, z),
        new THREE.Quaternion(),
        new THREE.Vector3(1, 1, 1),
      )
      posts.setMatrixAt(k, this.matrix)
      k += 1
    }
    posts.instanceMatrix.needsUpdate = true
    this.scene.add(posts)
  }

  buildTerrain(field: Battlefield) {
    this.disposeTerrain()
    this.cacheBrickRects(field)

    const brickMaterial = createBrickMaterial(createBrickMaps(128))
    this.brickMesh = new THREE.InstancedMesh(
      createBrickGeometry(),
      brickMaterial,
      BRICK_GRID * BRICK_GRID,
    )
    this.brickMesh.castShadow = true
    this.brickMesh.receiveShadow = true
    this.brickMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)

    for (let index = 0; index < BRICK_GRID * BRICK_GRID; index += 1) {
      if (!field.bricks[index]) {
        this.brickMesh.setMatrixAt(index, this.hiddenMatrix)
        continue
      }
      const rect = field.brickRect(index)
      this.setInstance(
        this.brickMesh,
        index,
        rect.x + BRICK_SIZE / 2,
        rect.y + BRICK_SIZE / 2,
        BRICK_SIZE / 2,
        this.brickScaleY(index),
      )
      this.tintBrick(index)
    }
    this.brickMesh.instanceMatrix.needsUpdate = true
    // instanceColor only exists after setColorAt — empty maps never tint.
    if (this.brickMesh.instanceColor)
      this.brickMesh.instanceColor.needsUpdate = true
    this.scene.add(this.brickMesh)

    const steelMaterial = createSteelMaterial(createSteelMaps(128))
    this.steelMesh = new THREE.InstancedMesh(
      createSteelGeometry(),
      steelMaterial,
      STEEL_GRID * STEEL_GRID,
    )
    this.steelMesh.castShadow = true
    this.steelMesh.receiveShadow = true
    this.steelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)

    for (let index = 0; index < STEEL_GRID * STEEL_GRID; index += 1) {
      if (!field.steels[index]) {
        this.steelMesh.setMatrixAt(index, this.hiddenMatrix)
        continue
      }
      const rect = field.steelRect(index)
      this.setInstance(
        this.steelMesh,
        index,
        rect.x + STEEL_SIZE / 2,
        rect.y + STEEL_SIZE / 2,
        STEEL_SIZE / 2,
      )
      this.tintSteel(index)
    }
    this.steelMesh.instanceMatrix.needsUpdate = true
    if (this.steelMesh.instanceColor)
      this.steelMesh.instanceColor.needsUpdate = true
    this.scene.add(this.steelMesh)

    // River trough: concrete underlay (seals holes) + curb on the rim.
    // Do NOT augmentWetConcrete — that shader discards river UVs and would erase the trough.
    const bedMaps = this.arenaConcrete ?? createConcreteMaps(512)
    const floorMaterial = createRiverFloorMaterial(bedMaps)

    // Keep the bed above the sand plateau so dunes never show through holes.
    const underlayY = Math.max(
      this.groundY - RIVER_DEPTH,
      (this.sea?.islandTopY ?? ISLAND_TOP_Y) + 0.08,
    )
    const underlay = new THREE.Mesh(
      new THREE.PlaneGeometry(FIELD_SIZE + 0.04, FIELD_SIZE + 0.04),
      floorMaterial,
    )
    underlay.rotation.x = -Math.PI / 2
    underlay.position.y = underlayY
    underlay.receiveShadow = true
    underlay.name = 'river-underlay'
    this.riverUnderlay = underlay

    const maxWalls = FIELD_BLOCKS * FIELD_BLOCKS * 4
    this.riverWallMesh = new THREE.InstancedMesh(
      createRiverCurbGeometry(),
      createRiverCurbMaterial(),
      maxWalls,
    )
    this.riverWallMesh.receiveShadow = true
    this.riverWallMesh.castShadow = true
    this.riverWallMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)

    const riverWaterGeo = new THREE.PlaneGeometry(
      FIELD_SIZE + 0.02,
      FIELD_SIZE + 0.02,
      FIELD_BLOCKS * 4,
      FIELD_BLOCKS * 4,
    )
    riverWaterGeo.rotateX(-Math.PI / 2)
    this.riverMesh = new THREE.Mesh(riverWaterGeo, this.riverWater.material)
    this.riverMesh.position.y = this.groundY + RIVER_WATER_OFFSET
    this.riverMesh.receiveShadow = true
    this.riverMesh.renderOrder = 2
    this.riverMesh.visible = false

    let hasSnow = false
    for (let i = 0; i < field.snows.length; i += 1) {
      if (field.snows[i]) {
        hasSnow = true
        break
      }
    }
    /** Dense in summer; winter keeps fewer stems so snow-dusted canopies read. */
    const treesPerCell = 9
    // Winter drops two corner stems — still fuller than a checkerboard.
    const treeSlots = hasSnow
      ? [0, 1, 2, 4, 6, 7, 8]
      : [0, 1, 2, 3, 4, 5, 6, 7, 8]
    const maxTrees = FIELD_BLOCKS * FIELD_BLOCKS * treesPerCell
    this.treeMesh = new THREE.InstancedMesh(
      createTreeGeometry(),
      this.treeFoliage.material,
      maxTrees,
    )
    this.treeMesh.castShadow = true
    this.treeMesh.receiveShadow = true
    this.treeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)

    let treeIndex = 0
    let wallIndex = 0
    const isRiver = (col: number, row: number) => {
      if (col < 0 || row < 0 || col >= FIELD_BLOCKS || row >= FIELD_BLOCKS) {
        return false
      }
      return !!field.rivers[row * FIELD_BLOCKS + col]
    }
    // Thin deck lip; low concrete curb sits on the hole perimeter.
    const deckLip = 0.06
    const curbOffset = 0.5 - deckLip
    const curbY = this.groundY + 0.01
    const placeCurbSpan = (
      x: number,
      z: number,
      length: number,
      rotY: number,
    ) => {
      this.matrix.compose(
        new THREE.Vector3(x, curbY, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
        new THREE.Vector3(Math.max(length, 0.08), 1, 1),
      )
      this.riverWallMesh!.setMatrixAt(wallIndex, this.matrix)
      wallIndex += 1
    }
    const mergeIntervals = (raw: Array<[number, number]>) => {
      if (raw.length === 0) return [] as Array<[number, number]>
      const sorted = raw.slice().sort((a, b) => a[0] - b[0])
      const out: Array<[number, number]> = [[sorted[0][0], sorted[0][1]]]
      for (let i = 1; i < sorted.length; i += 1) {
        const cur = sorted[i]
        const last = out[out.length - 1]
        if (cur[0] <= last[1] + 1e-4) {
          last[1] = Math.max(last[1], cur[1])
        } else {
          out.push([cur[0], cur[1]])
        }
      }
      return out
    }

    // Merge curb edges into continuous spans (no posts).
    const horiz = new Map<number, Array<[number, number]>>()
    const vert = new Map<number, Array<[number, number]>>()
    const addInterval = (
      map: Map<number, Array<[number, number]>>,
      key: number,
      a: number,
      b: number,
    ) => {
      const lo = Math.min(a, b)
      const hi = Math.max(a, b)
      const list = map.get(key)
      if (list) list.push([lo, hi])
      else map.set(key, [[lo, hi]])
    }

    for (let cell = 0; cell < FIELD_BLOCKS * FIELD_BLOCKS; cell += 1) {
      const rect = field.cellRect(cell)
      const centreX = rect.x + 0.5
      const centreY = rect.y + 0.5
      const col = cell % FIELD_BLOCKS
      const row = (cell / FIELD_BLOCKS) | 0

      if (field.rivers[cell]) {
        const world = cellToWorld(centreX, centreY)
        const cx = world.x
        const cz = world.z
        // Endpoints meet at curbOffset so outer / inner corners close cleanly.
        const alongEnd = (
          orthoRiver: boolean,
          diagRiver: boolean,
          inward: number,
        ) => {
          if (!orthoRiver) return inward * curbOffset
          if (!diagRiver) return inward * 0.5
          // Concave fold: reach the perpendicular curb on the diagonal cell.
          return inward * (1 - curbOffset)
        }
        if (!isRiver(col + 1, row)) {
          const z0 =
            cz + alongEnd(isRiver(col, row - 1), isRiver(col + 1, row - 1), -1)
          const z1 =
            cz + alongEnd(isRiver(col, row + 1), isRiver(col + 1, row + 1), 1)
          addInterval(vert, cx + curbOffset, z0, z1)
        }
        if (!isRiver(col - 1, row)) {
          const z0 =
            cz + alongEnd(isRiver(col, row - 1), isRiver(col - 1, row - 1), -1)
          const z1 =
            cz + alongEnd(isRiver(col, row + 1), isRiver(col - 1, row + 1), 1)
          addInterval(vert, cx - curbOffset, z0, z1)
        }
        if (!isRiver(col, row + 1)) {
          const x0 =
            cx + alongEnd(isRiver(col - 1, row), isRiver(col - 1, row + 1), -1)
          const x1 =
            cx + alongEnd(isRiver(col + 1, row), isRiver(col + 1, row + 1), 1)
          addInterval(horiz, cz + curbOffset, x0, x1)
        }
        if (!isRiver(col, row - 1)) {
          const x0 =
            cx + alongEnd(isRiver(col - 1, row), isRiver(col - 1, row - 1), -1)
          const x1 =
            cx + alongEnd(isRiver(col + 1, row), isRiver(col + 1, row - 1), 1)
          addInterval(horiz, cz - curbOffset, x0, x1)
        }
      }

      if (field.forests[cell]) {
        // 3×3 grid with jitter; winter uses every other slot for a thinner stand.
        for (const i of treeSlots) {
          const gx = (i % 3) - 1
          const gz = ((i / 3) | 0) - 1
          const jitter = ((cell * 17 + i * 31) % 100) / 100
          const ox = gx * 0.28 + (jitter - 0.5) * 0.1
          const oz =
            gz * 0.28 + (((cell * 13 + i * 19) % 100) / 100 - 0.5) * 0.1
          const world = cellToWorld(centreX + ox, centreY + oz)
          const scale = 0.95 + ((cell + i) % 4) * 0.08
          this.matrix.compose(
            new THREE.Vector3(world.x, this.groundY, world.z),
            new THREE.Quaternion().setFromEuler(
              new THREE.Euler(0, (cell * 1.7 + i * 0.9) % (Math.PI * 2), 0),
            ),
            new THREE.Vector3(scale, scale, scale),
          )
          this.treeMesh.setMatrixAt(treeIndex, this.matrix)
          treeIndex += 1
        }
      }
    }

    for (const [z, raw] of horiz) {
      for (const [a, b] of mergeIntervals(raw)) {
        placeCurbSpan((a + b) / 2, z, Math.max(b - a, 0.08), 0)
      }
    }
    for (const [x, raw] of vert) {
      for (const [a, b] of mergeIntervals(raw)) {
        placeCurbSpan(x, (a + b) / 2, Math.max(b - a, 0.08), Math.PI / 2)
      }
    }

    // Only the instances actually placed need to be drawn — the trees are
    // ~300 triangles each, so the unused slots were ~450k wasted triangles
    // every frame.
    this.treeMesh.count = treeIndex
    this.riverWallMesh.count = wallIndex

    this.wetGround?.setRiverCells(field.rivers)
    this.wetGround?.setSnowCells(field.snows)
    // Share the arena river mask so the water sheet clips to one continuous surface.
    if (this.wetGround) {
      this.riverWater.uniforms.uRiverMask.value =
        this.wetGround.uniforms.uRiverMask.value
      this.riverWater.uniforms.uMaskScale.value =
        this.wetGround.uniforms.uMaskScale.value
      this.riverWater.uniforms.uRiverCut.value =
        this.wetGround.uniforms.uRiverCut.value
    }
    if (this.riverMesh) {
      this.riverMesh.position.y = this.groundY + RIVER_WATER_OFFSET
      this.riverMesh.visible = this.wetGround
        ? this.wetGround.uniforms.uRiverCut.value > 0.5
        : false
    }
    this.riverWallMesh.instanceMatrix.needsUpdate = true
    this.treeMesh.instanceMatrix.needsUpdate = true

    // One snow sheet for the whole field — mask punches cells; soft UVs are
    // continuous in world XZ so neighbouring snow has no tile seams.
    this.sea?.setSnowBeach(hasSnow)
    this.treeFoliage.setSnowCovered(hasSnow)
    if (hasSnow) {
      const snowMask = createSnowMaskTexture(
        field.snows,
        buildSnowWallCells(field),
      )
      // Wet ground fades under the drift instead of stopping dead at the
      // cell border — a stain keeps running underneath the snow bank.
      this.wetGround?.setSnowMask(snowMask)
      if (!this.snowMaps) this.snowMaps = createSnowMaps()
      const snowMaterial = createSnowMaterial(
        this.snowMaps,
        snowMask,
        FIELD_SIZE,
        this.wetGround?.snowRutUniforms,
      )
      snowMaterial.userData.snowMask = snowMask
      const snow = new THREE.Mesh(createSnowGeometry(), snowMaterial)
      snow.position.y = this.groundY + 0.025
      snow.receiveShadow = true
      snow.renderOrder = 1
      this.snowMesh = snow
      this.scene.add(snow)
    }

    if (this.riverUnderlay) this.scene.add(this.riverUnderlay)
    this.scene.add(this.riverWallMesh)
    if (this.riverMesh) this.scene.add(this.riverMesh)
    this.scene.add(this.treeMesh)

    if (field.eagle) {
      const eagle = createEagleModel()
      const world = cellToWorld(field.eagle.x + 0.5, field.eagle.y + 0.5)
      eagle.position.set(world.x, this.groundY, world.z)
      this.scene.add(eagle)
      this.eagleMesh = eagle
      const glow = eagle.userData.glowMaterial
      if (glow instanceof THREE.MeshStandardMaterial) this.eagleGlow = glow

      // Soft fill high above the emblem — warms the pad without washing out
      // sun shading on the mesh (grazing lights caused teal/red fringe).
      const light = new THREE.PointLight(0xffd98a, 1.2, 5, 2)
      light.position.set(world.x, this.groundY + 1.5, world.z)
      this.scene.add(light)
      this.eagleLight = light
    }
  }

  private setInstance(
    mesh: THREE.InstancedMesh,
    index: number,
    x: number,
    y: number,
    height: number,
    scaleY = 1,
  ) {
    const world = cellToWorld(x, y)
    this.matrix.compose(
      new THREE.Vector3(world.x, this.groundY + height * scaleY, world.z),
      new THREE.Quaternion(),
      new THREE.Vector3(1, scaleY, 1),
    )
    mesh.setMatrixAt(index, this.matrix)
  }

  /**
   * Per-brick hue / value so walls read as mixed kiln lots — deep wine,
   * bright orange, and dusty rose — not one flat red.
   */
  private tintBrick(index: number) {
    if (!this.brickMesh) return
    const [r, g, b] = brickTintRgb(index)
    this.color.setRGB(r, g, b)
    this.brickMesh.setColorAt(index, this.color)
  }

  private ensureBrickDebris() {
    if (!this.brickDebris) this.brickDebris = new BrickDebrisSystem(this.scene)
    return this.brickDebris
  }

  private ensureExplosionFx() {
    if (!this.explosionFx) this.explosionFx = new ExplosionSystem(this.scene)
    return this.explosionFx
  }

  /** Slight thickness jitter so a wall isn't one flat slab. */
  private brickScaleY(index: number) {
    return 0.96 + ((index * 19) % 5) * 0.012
  }

  /** Light grayscale multiply so rivets and wear keep their relative tones. */
  private tintSteel(index: number) {
    if (!this.steelMesh) return
    const shade = 0.92 + ((index * 29) % 7) * 0.02
    this.color.setRGB(shade, shade, shade)
    this.steelMesh.setColorAt(index, this.color)
  }

  hideBrick(index: number) {
    if (!this.brickMesh) return
    this.brickMesh.setMatrixAt(index, this.hiddenMatrix)
    this.brickMesh.instanceMatrix.needsUpdate = true
  }

  /** Scatter brick chips from a destroyed brick cell. */
  spawnBrickDebris(index: number, direction: Direction) {
    const rect = this.brickRects.get(index)
    if (!rect) return
    const world = cellToWorld(rect.x + BRICK_SIZE / 2, rect.y + BRICK_SIZE / 2)
    const [r, g, b] = brickTintRgb(index)
    const debris = this.ensureBrickDebris()
    debris.setGroundY(this.groundY)
    debris.spawn(world.x, world.z, direction, { r, g, b })
  }

  showBrick(index: number) {
    if (!this.brickMesh) return
    const rect = this.brickRects.get(index)
    if (!rect) return
    this.setInstance(
      this.brickMesh,
      index,
      rect.x + BRICK_SIZE / 2,
      rect.y + BRICK_SIZE / 2,
      BRICK_SIZE / 2,
      this.brickScaleY(index),
    )
    this.tintBrick(index)
    this.brickMesh.instanceMatrix.needsUpdate = true
    this.brickMesh.instanceColor!.needsUpdate = true
  }

  /** Cached brick rectangles so bricks can be restored later. */
  private readonly brickRects = new Map<number, { x: number; y: number }>()

  cacheBrickRects(field: Battlefield) {
    this.brickRects.clear()
    for (let index = 0; index < BRICK_GRID * BRICK_GRID; index += 1) {
      const rect = field.brickRect(index)
      this.brickRects.set(index, { x: rect.x, y: rect.y })
    }
  }

  showSteel(index: number, field: Battlefield) {
    if (!this.steelMesh) return
    const rect = field.steelRect(index)
    this.setInstance(
      this.steelMesh,
      index,
      rect.x + STEEL_SIZE / 2,
      rect.y + STEEL_SIZE / 2,
      STEEL_SIZE / 2,
    )
    this.tintSteel(index)
    this.steelMesh.instanceMatrix.needsUpdate = true
    this.steelMesh.instanceColor!.needsUpdate = true
  }

  hideSteel(index: number) {
    if (!this.steelMesh) return
    this.steelMesh.setMatrixAt(index, this.hiddenMatrix)
    this.steelMesh.instanceMatrix.needsUpdate = true
  }

  setEagleAlive(alive: boolean) {
    if (this.eagleMesh) this.eagleMesh.visible = alive
    if (this.eagleGlow) {
      this.eagleGlow.emissiveIntensity = alive ? EAGLE_GLOW_ALIVE : 0
    }
    if (this.eagleLight) {
      this.eagleLight.visible = alive
      this.eagleLight.intensity = alive ? 1.2 : 0
    }
  }

  addTank(tank: Tank) {
    const palette = this.paletteFor(tank, 0)
    const group = createTankModel(tank.level, palette)
    const shield = createShieldModel()
    group.add(shield)
    this.scene.add(group)
    this.tankVisuals.set(tank.id, {
      group,
      shield,
      level: tank.level,
      tintMeshes: collectTintMeshes(group),
      lastPaletteKey: paletteKey(palette),
      muzzleLocal: readMuzzleLocal(group),
    })
    this.updateTank(tank, 0)
  }

  updateTank(tank: Tank, clockMs = 0) {
    let visual = this.tankVisuals.get(tank.id)
    if (!visual) return

    // Rebuild the mesh when a star power-up upgrades the tank's silhouette.
    if (visual.level !== tank.level) {
      const palette = this.paletteFor(tank, clockMs)
      this.scene.remove(visual.group)
      this.disposeObject(visual.group)
      const group = createTankModel(tank.level, palette)
      const shield = createShieldModel()
      group.add(shield)
      this.scene.add(group)
      visual = {
        group,
        shield,
        level: tank.level,
        tintMeshes: collectTintMeshes(group),
        lastPaletteKey: paletteKey(palette),
        muzzleLocal: readMuzzleLocal(group),
      }
      this.tankVisuals.set(tank.id, visual)
    } else if (tank.side === 'bot') {
      const palette = this.paletteFor(tank, clockMs)
      const glow = tank.withPowerUp ? powerUpFlashAmount(clockMs) : 0
      // Power-up carriers lerp every frame; HP blink still keys off palette.
      const key = `${paletteKey(palette)}:${glow.toFixed(2)}`
      if (key !== visual.lastPaletteKey) {
        applyPalette(visual.tintMeshes, palette, glow)
        visual.lastPaletteKey = key
      }
    }

    const world = cellToWorld(tank.x + 0.5, tank.y + 0.5)
    visual.group.rotation.y = directionRotation(tank.direction)
    visual.group.scale.setScalar(1)
    this.updateShieldVisual(visual.shield, tank.helmetDuration, clockMs)

    // Flash into existence high above the cell, then drop onto the deck.
    if (tank.spawnProgress >= 1) {
      visual.group.position.set(world.x, this.groundY, world.z)
      visual.group.visible = tank.visible
    } else if (tank.spawnProgress < SPAWN_FLASH_END) {
      // Rapid blink at altitude — reads as a teleport / materialise.
      const blink =
        Math.sin((tank.spawnProgress / SPAWN_FLASH_END) * Math.PI * 6) > 0
      visual.group.position.set(
        world.x,
        this.groundY + SPAWN_DROP_HEIGHT,
        world.z,
      )
      visual.group.visible = tank.visible && blink
    } else {
      const t = (tank.spawnProgress - SPAWN_FLASH_END) / (1 - SPAWN_FLASH_END)
      // Ease-in fall (accelerates), soft settle near the ground.
      const fall = t * t
      const settle = t * t * (3 - 2 * t)
      const height = SPAWN_DROP_HEIGHT * (1 - fall * 0.85 - settle * 0.15)
      visual.group.position.set(world.x, this.groundY + height, world.z)
      visual.group.visible = tank.visible
    }

    if (tank.visible && tank.spawnProgress >= 1) {
      this.wetGround?.notifyTankMotion(
        tank.id,
        world.x,
        world.z,
        clockMs / 1000,
        visual.group.rotation.y,
        tankTrackHalfWidth(tank.level),
      )
    }
  }

  private updateShieldVisual(
    shield: THREE.Group,
    helmetDuration: number,
    clockMs: number,
  ) {
    const active = helmetDuration > 0
    shield.visible = active
    if (!active) return

    const t = clockMs / 1000
    // Soft breath + counter-rotating rings so the dome never looks static.
    const pulse = 0.94 + Math.sin(t * 5.2) * 0.06
    shield.scale.setScalar(pulse)
    const ringA = shield.getObjectByName('shieldRingA')
    const ringB = shield.getObjectByName('shieldRingB')
    if (ringA) ringA.rotation.z = t * 1.8
    if (ringB) {
      ringB.rotation.y = -t * 2.4
      ringB.rotation.z = 0.4 + t * 1.1
    }
    for (let i = 0; i < 3; i++) {
      const arc = shield.getObjectByName(`shieldArc${i}`)
      if (arc) arc.rotation.y = (i / 3) * Math.PI * 2 + t * 1.35
    }

    const shellMat = shield.userData.shellMat as THREE.MeshStandardMaterial
    const rimMat = shield.userData.rimMat as THREE.MeshStandardMaterial
    const ringMat = shield.userData.ringMat as THREE.MeshBasicMaterial
    const arcMat = shield.userData.arcMat as THREE.MeshBasicMaterial
    // Urgency flicker when the helmet is about to expire.
    const low = helmetDuration < 1800
    const flicker = low ? 0.55 + Math.sin(t * 18) * 0.45 : 1
    if (shellMat) shellMat.opacity = 0.08 + Math.sin(t * 3.4) * 0.04 * flicker
    if (rimMat) rimMat.opacity = 0.12 + Math.sin(t * 4.1 + 1) * 0.05 * flicker
    if (ringMat) ringMat.opacity = 0.22 + Math.sin(t * 6) * 0.1 * flicker
    if (arcMat) arcMat.opacity = 0.14 + Math.sin(t * 5 + 0.5) * 0.06 * flicker
  }

  private paletteFor(tank: Tank, clockMs: number): TankPalette {
    if (tank.side === 'player') {
      return tank.playerIndex === 0
        ? TANK_PALETTES.player
        : TANK_PALETTES.player2
    }
    return resolveBotPalette(tank.level, tank.hp, tank.withPowerUp, clockMs)
  }

  removeTank(id: number) {
    const visual = this.tankVisuals.get(id)
    if (!visual) return
    this.scene.remove(visual.group)
    this.disposeObject(visual.group)
    this.tankVisuals.delete(id)
    this.wetGround?.clearTank(id)
  }

  /**
   * Releases the GPU resources of a removed prop.
   * Geometry shared with the tank kit prototype is left alone — it outlives
   * every instance that uses it.
   */
  private disposeObject(root: THREE.Object3D) {
    root.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      if (!mesh.geometry.userData.shared) mesh.geometry.dispose()
      const material = mesh.material
      if (Array.isArray(material)) {
        for (const item of material) item.dispose()
      } else {
        material.dispose()
      }
    })
  }

  addBullet(bullet: Bullet) {
    const group = createBulletModel()
    this.scene.add(group)
    this.bulletVisuals.set(bullet.id, group)
    this.updateBullet(bullet)
  }

  updateBullet(bullet: Bullet, clockMs = 0) {
    const group = this.bulletVisuals.get(bullet.id)
    if (!group) return
    const world = cellToWorld(bullet.x + BULLET_HALF, bullet.y + BULLET_HALF)
    const height =
      (group.userData.flightHeight as number | undefined) ??
      this.muzzleHeightFor(bullet.ownerId)
    group.userData.flightHeight = height
    group.position.set(world.x, this.groundY + height, world.z)
    group.rotation.y = directionRotation(bullet.direction)

    const flame = group.userData.flame as THREE.Group | undefined
    if (flame) {
      // Flicker the exhaust so it reads as fire, not a solid glow stick.
      const pulse = 0.85 + 0.2 * Math.sin(clockMs * 0.045 + bullet.id * 1.7)
      const stretch = 0.9 + 0.25 * Math.sin(clockMs * 0.07 + bullet.id)
      flame.scale.set(pulse, pulse, stretch)
    }
  }

  removeBullet(id: number) {
    const group = this.bulletVisuals.get(id)
    if (!group) return
    this.scene.remove(group)
    this.disposeObject(group)
    this.bulletVisuals.delete(id)
  }

  addPowerUp(powerUp: PowerUp) {
    const group = createPowerUpModel(powerUp.name)
    this.scene.add(group)
    this.powerUpVisuals.set(powerUp.id, {
      group,
      phase: random(0, Math.PI * 2, true),
    })
    this.updatePowerUp(powerUp, 0)
  }

  updatePowerUp(powerUp: PowerUp, time: number) {
    const visual = this.powerUpVisuals.get(powerUp.id)
    if (!visual) return
    const world = cellToWorld(powerUp.x, powerUp.y)
    visual.group.position.set(
      world.x,
      this.groundY + 0.5 + Math.sin(time * 3 + visual.phase) * 0.08,
      world.z,
    )
    visual.group.rotation.y = time * 1.8 + visual.phase
    visual.group.visible = powerUp.visible
  }

  removePowerUp(id: number) {
    const visual = this.powerUpVisuals.get(id)
    if (!visual) return
    this.scene.remove(visual.group)
    this.disposeObject(visual.group)
    this.powerUpVisuals.delete(id)
  }

  /**
   * Tiny omnidirectional spark burst — used when two bullets cancel each other.
   * `x`/`y` are cell centres.
   */
  spawnBulletSparks(x: number, y: number) {
    const group = new THREE.Group()
    const world = cellToWorld(x, y)
    group.position.set(world.x, this.groundY + 0.38, world.z)

    const flash = new THREE.Mesh(
      BULLET_SPARK_FLASH_GEOMETRY,
      new THREE.MeshStandardMaterial({
        color: 0xfff4c0,
        emissive: 0xffcc55,
        emissiveIntensity: 2.6,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        roughness: 1,
      }),
    )
    group.add(flash)

    const sparks: THREE.Mesh[] = []
    const sparkCount = 9
    for (let i = 0; i < sparkCount; i += 1) {
      const hot = i % 2 === 0
      const material = new THREE.MeshStandardMaterial({
        color: hot ? 0xffe08a : 0xff6a22,
        emissive: hot ? 0xffaa22 : 0xff4400,
        emissiveIntensity: 2.2,
        transparent: true,
        opacity: 1,
        roughness: 1,
        depthWrite: false,
      })
      const spark = new THREE.Mesh(BULLET_SPARK_GEOMETRY, material)
      const angle = (i / sparkCount) * Math.PI * 2 + random(0, 0.5, true)
      const speed = random(1.4, 3.2, true)
      spark.userData.velocity = new THREE.Vector3(
        Math.cos(angle) * speed,
        random(1.0, 2.6, true),
        Math.sin(angle) * speed,
      )
      group.add(spark)
      sparks.push(spark)
    }

    this.scene.add(group)
    this.muzzleFlashes.push({ group, sparks, flash, age: 0, duration: 180 })
  }

  /** Brief muzzle flare + sparks at the tank's gun tip. */
  spawnMuzzleFlash(tankId: number, direction: Direction) {
    const tip = this.getMuzzleWorld(tankId)
    if (!tip) return

    const group = new THREE.Group()
    group.position.copy(tip)
    group.rotation.y = directionRotation(direction)

    const flash = new THREE.Mesh(
      MUZZLE_CONE_GEOMETRY,
      new THREE.MeshStandardMaterial({
        color: 0xfff2b0,
        emissive: 0xffaa33,
        emissiveIntensity: 2.4,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        roughness: 1,
      }),
    )
    // Local +Z is forward after directionRotation.
    flash.rotation.x = Math.PI / 2
    flash.position.z = 0.04
    group.add(flash)

    const sparks: THREE.Mesh[] = []
    const sparkCount = 7
    for (let i = 0; i < sparkCount; i += 1) {
      const material = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0xffcc55 : 0xff6a22,
        emissive: i % 2 === 0 ? 0xffaa22 : 0xff4400,
        emissiveIntensity: 2,
        transparent: true,
        opacity: 1,
        roughness: 1,
        depthWrite: false,
      })
      const spark = new THREE.Mesh(MUZZLE_SPARK_GEOMETRY, material)
      const spread = (random(0, 1, true) - 0.5) * 1.4
      const up = (random(0, 1, true) - 0.2) * 0.9
      const forward = random(2.2, 4.2, true)
      // Local space: +Z forward, +Y up, +X side.
      spark.userData.velocity = new THREE.Vector3(spread, up, forward)
      spark.position.set(0, 0, 0.02)
      group.add(spark)
      sparks.push(spark)
    }

    this.scene.add(group)
    this.muzzleFlashes.push({ group, sparks, flash, age: 0, duration: 140 })
  }

  private muzzleHeightFor(tankId: number) {
    const visual = this.tankVisuals.get(tankId)
    return visual?.muzzleLocal.y ?? 0.42
  }

  private getMuzzleWorld(tankId: number) {
    const visual = this.tankVisuals.get(tankId)
    if (!visual) return null
    visual.group.updateMatrixWorld(true)
    const { x, y, z } = visual.muzzleLocal
    this.muzzleWorld.set(x, y, z)
    visual.group.localToWorld(this.muzzleWorld)
    return this.muzzleWorld
  }

  /**
   * Textured blast scar on the concrete after a tank explodes.
   * `x`/`y` are cell centres. Fades out over several seconds.
   */
  spawnCrater(x: number, y: number, scale = 1) {
    if (!this.craterMaps) this.craterMaps = createCraterMaps(256)
    if (!this.craterGeometry) {
      this.craterGeometry = new THREE.PlaneGeometry(CRATER_SIZE, CRATER_SIZE)
      this.craterGeometry.rotateX(-Math.PI / 2)
    }

    const material = createCraterMaterial(this.craterMaps)
    const mesh = new THREE.Mesh(this.craterGeometry, material)
    const world = cellToWorld(x, y)
    // Sit just above the arena slab to avoid z-fighting.
    mesh.position.set(world.x, this.groundY + 0.022, world.z)
    mesh.rotation.y = random(0, Math.PI * 2, true)
    // Slight oval so scars don't look stamped from one cookie cutter.
    const stretch = 0.86 + random(0, 0.22, true)
    const sx = scale * stretch
    const sz = scale / stretch
    mesh.scale.set(sx, 1, sz)
    mesh.renderOrder = 1

    this.scene.add(mesh)
    this.craters.push({
      mesh,
      material,
      baseScaleX: sx,
      baseScaleZ: sz,
      age: 0,
      duration: CRATER_DURATION,
    })
  }

  /**
   * Blast FX at a cell centre. Scale ≥ 1 gets metal scraps (tank / eagle);
   * smaller scales stay as bullet pops.
   */
  spawnExplosion(
    x: number,
    y: number,
    color = 0xffb347,
    scale = 1,
    height = 0.35,
  ) {
    const fx = this.ensureExplosionFx()
    fx.setGroundY(this.groundY)
    const world = cellToWorld(x, y)
    fx.spawn(world.x, world.z, color, scale, height)
  }

  private updateExplosions(dt: number) {
    this.explosionFx?.update(dt)
    this.updateMuzzleFlashes(dt)
    this.updateCraters(dt)
    this.brickDebris?.update(dt)
  }

  private updateCraters(dt: number) {
    for (let i = this.craters.length - 1; i >= 0; i -= 1) {
      const crater = this.craters[i]
      crater.age += dt
      const t = crater.age / crater.duration

      if (t >= 1) {
        this.disposeCrater(crater)
        this.craters.splice(i, 1)
        continue
      }

      // Hold full strength briefly, then ease out so the scar "settles" away.
      const fade = t < 0.2 ? 0 : (t - 0.2) / 0.8
      const opacity = 1 - fade * fade * (3 - 2 * fade)
      crater.material.opacity = 0.92 * opacity
      // Soft shrink near the end so the pit doesn't pop off as a hard disc.
      const shrink = 1 - fade * 0.12
      crater.mesh.scale.set(
        crater.baseScaleX * shrink,
        1,
        crater.baseScaleZ * shrink,
      )
    }
  }

  private disposeCrater(crater: Crater) {
    this.scene.remove(crater.mesh)
    // Shared geometry / maps — only the per-instance material is owned here.
    crater.material.dispose()
  }

  private updateMuzzleFlashes(dt: number) {
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i -= 1) {
      const fx = this.muzzleFlashes[i]
      fx.age += dt
      const t = fx.age / fx.duration

      if (t >= 1) {
        this.scene.remove(fx.group)
        ;(fx.flash.material as THREE.Material).dispose()
        each(fx.sparks, (spark) => {
          ;(spark.material as THREE.Material).dispose()
        })
        this.muzzleFlashes.splice(i, 1)
        continue
      }

      const bloom = 1 + t * 1.6
      fx.flash.scale.set(bloom * (1 - t * 0.4), 1 - t * 0.5, bloom)
      ;(fx.flash.material as THREE.MeshStandardMaterial).opacity =
        0.95 * (1 - t)
      ;(fx.flash.material as THREE.MeshStandardMaterial).emissiveIntensity =
        2.4 * (1 - t)

      for (const spark of fx.sparks) {
        const velocity = spark.userData.velocity as THREE.Vector3
        velocity.y -= 6 * (dt / 1000)
        spark.position.addScaledVector(velocity, dt / 1000)
        spark.scale.setScalar(1 - t * 0.7)
        ;(spark.material as THREE.MeshStandardMaterial).opacity = 1 - t
      }
    }
  }

  private disposeTerrain() {
    for (const mesh of [this.brickMesh, this.steelMesh]) {
      if (!mesh) continue
      this.scene.remove(mesh)
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    }
    if (this.snowMesh) {
      this.scene.remove(this.snowMesh)
      this.snowMesh.geometry.dispose()
      const snowMat = this.snowMesh.material as THREE.MeshStandardMaterial
      // The wet shader samples this texture — drop it before disposal.
      this.wetGround?.setSnowMask(null)
      snowMat.userData.snowMask?.dispose()
      // Shared snow.jpg / snow_normal.jpg live on `snowMaps` for the scene lifetime.
      snowMat.dispose()
      this.snowMesh = undefined
    }
    this.sea?.setSnowBeach(false)
    if (this.treeMesh) {
      this.scene.remove(this.treeMesh)
      this.treeMesh.geometry.dispose()
      // Shared foliage material lives on `treeFoliage` for the scene lifetime.
      this.treeMesh = undefined
    }
    this.treeFoliage.setSnowCovered(false)
    this.brickMesh = undefined
    this.steelMesh = undefined
    this.snowMesh = undefined

    if (this.riverUnderlay) {
      this.scene.remove(this.riverUnderlay)
      this.riverUnderlay.geometry.dispose()
      ;(this.riverUnderlay.material as THREE.Material).dispose()
      this.riverUnderlay = undefined
    }
    if (this.riverWallMesh) {
      this.scene.remove(this.riverWallMesh)
      this.riverWallMesh.geometry.dispose()
      ;(this.riverWallMesh.material as THREE.Material).dispose()
      this.riverWallMesh = undefined
    }
    if (this.riverMesh) {
      this.scene.remove(this.riverMesh)
      this.riverMesh.geometry.dispose()
      // Shared Seascape material lives on `riverWater` for the scene lifetime.
      this.riverMesh = undefined
    }

    if (this.eagleMesh) {
      this.scene.remove(this.eagleMesh)
      this.eagleMesh = undefined
    }
    this.eagleGlow = undefined
    if (this.eagleLight) {
      this.scene.remove(this.eagleLight)
      this.eagleLight = undefined
    }
  }

  clearEntities() {
    for (const id of [...this.tankVisuals.keys()]) this.removeTank(id)
    for (const id of [...this.bulletVisuals.keys()]) this.removeBullet(id)
    for (const id of [...this.powerUpVisuals.keys()]) this.removePowerUp(id)
    this.explosionFx?.clear()
    for (const crater of this.craters) this.disposeCrater(crater)
    this.craters.length = 0
    for (const flash of this.muzzleFlashes) {
      this.scene.remove(flash.group)
      // Materials are per shot; the geometries are shared.
      ;(flash.flash.material as THREE.Material).dispose()
      each(flash.sparks, (spark) => {
        ;(spark.material as THREE.Material).dispose()
      })
    }
    this.muzzleFlashes.length = 0
    this.brickDebris?.clear()
  }

  /** 1 = fit the full battlefield; higher zooms in. */
  setViewZoom(zoom: number) {
    this.viewZoom = clamp(zoom, 1, 4.5)
    this.resize()
  }

  showStatistics() {
    this.statisticsView.show()
    this.resize()
  }

  hideStatistics() {
    this.statisticsView.hide()
  }

  setStatisticsFrame(frame: StatisticsFrame) {
    this.statisticsView.setFrame(frame)
  }

  resize() {
    // Measure the canvas box instead of the window: the game may run inside a
    // container that is sized by the host app, not by the viewport.
    const rect = this.canvas.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width || window.innerWidth))
    const height = Math.max(1, Math.round(rect.height || window.innerHeight))

    // Never render above the display's own resolution.
    this.renderRatio = Math.min(this.renderRatio, this.deviceRatio())
    this.renderer.setPixelRatio(this.renderRatio)
    // `false` keeps the CSS size in charge of the layout; the drawing buffer
    // is still scaled by the pixel ratio so the render stays sharp.
    this.renderer.setSize(width, height, false)

    const aspect = width / height
    const neededWidth = FIELD_SIZE + FIELD_PADDING * 2
    const neededHeight =
      FIELD_SIZE * Math.cos(CAMERA_TILT) + FIELD_PADDING_Y * 2

    let halfWidth: number
    let halfHeight: number
    if (aspect >= neededWidth / neededHeight) {
      halfHeight = neededHeight / 2
      halfWidth = halfHeight * aspect
    } else {
      halfWidth = neededWidth / 2
      halfHeight = halfWidth / aspect
    }

    halfWidth /= this.viewZoom
    halfHeight /= this.viewZoom

    this.camera.left = -halfWidth
    this.camera.right = halfWidth
    this.camera.top = halfHeight
    this.camera.bottom = -halfHeight
    this.camera.updateProjectionMatrix()
    this.composer.setSize(width, height)
    this.composer.setPixelRatio(this.renderer.getPixelRatio())
    this.statisticsView.setSize(
      width,
      height,
      this.renderer.getPixelRatio(),
      this.canvas,
    )
  }

  /** The resolution the display would like us to render at. */
  private deviceRatio() {
    return clamp(window.devicePixelRatio || 1, 0.5, MAX_PIXEL_RATIO)
  }

  /**
   * Adaptive resolution: trade pixels for frames when the GPU falls behind.
   * The decision counts missed vsyncs instead of averaging frame time,
   * because a display locked to 60fps reports the same 16.7ms whether it is
   * smooth or dropping every third frame. Climbing back up therefore needs
   * frames that land well inside the vsync interval — a 60Hz display keeps
   * the resolution it settled on rather than probing upward and stuttering,
   * while a 120Hz display has the headroom and climbs back on its own.
   */
  private adaptResolution(dt: number) {
    this.frames += 1
    if (this.frames < ADAPT_WARMUP_FRAMES) return

    this.windowFrames += 1
    this.windowTime += dt
    if (dt > MISSED_VSYNC_MS) this.windowMisses += 1
    if (this.windowFrames < ADAPT_WINDOW) return

    const missed = this.windowMisses
    const average = this.windowTime / this.windowFrames
    this.windowFrames = 0
    this.windowTime = 0
    this.windowMisses = 0

    const floor = this.deviceRatio() * MIN_RENDER_SCALE
    if (missed >= ADAPT_MISSED && this.renderRatio > floor) {
      this.renderRatio = Math.max(floor, this.renderRatio - PIXEL_RATIO_STEP)
      this.resize()
    } else if (missed === 0 && average < FRAME_HEADROOM_MS) {
      this.renderRatio = Math.min(
        this.deviceRatio(),
        this.renderRatio + PIXEL_RATIO_STEP,
      )
      this.resize()
    }
  }

  render(dt: number, time: number) {
    if (this.statisticsView.isActive()) {
      this.statisticsView.render(this.renderer)
      return
    }

    // Dev builds keep the resolution pinned: the adaptive system would
    // silently change the buffer size mid-session, which makes frame
    // timings incomparable and the picture jump under you.
    if (!import.meta.env.DEV) this.adaptResolution(dt)
    this.updateExplosions(dt)
    this.riverWater.uniforms.uTime.value = time / 1000
    this.riverWater.uniforms.uEye.value.copy(this.camera.position)
    this.treeFoliage.uniforms.uTime.value = time / 1000
    this.treeFoliage.uniforms.uLightDirection.value
      .copy(this.sunPosition)
      .normalize()
    if (this.eagleMesh?.visible) {
      const wave = Math.sin(time * 0.0042)
      if (this.eagleGlow) {
        this.eagleGlow.emissiveIntensity =
          EAGLE_GLOW_ALIVE * 0.75 + wave * (EAGLE_GLOW_ALIVE * 0.45)
      }
      if (this.eagleLight) {
        this.eagleLight.intensity = 1.0 + wave * 0.35
      }
    }
    this.wetGround?.update(this.renderer, this.scene, this.camera, time / 1000)
    this.sea?.update(this.camera)
    this.composer.render()
  }
}

function readMuzzleLocal(group: THREE.Group): MuzzleLocal {
  const muzzle = group.userData.muzzleLocal as MuzzleLocal | undefined
  return muzzle ?? { x: 0, y: 0.42, z: 0.55 }
}

function collectTintMeshes(group: THREE.Group) {
  const meshes: THREE.Mesh[] = []
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    const material = object.material
    if (
      material instanceof THREE.MeshStandardMaterial &&
      material.userData.tintRole
    ) {
      meshes.push(object)
    }
  })
  return meshes
}

function applyPalette(meshes: THREE.Mesh[], palette: TankPalette, glow = 0) {
  for (const mesh of meshes) {
    const material = mesh.material
    if (!(material instanceof THREE.MeshStandardMaterial)) continue
    applyCamoMap(material, palette, glow)
  }
}

function paletteKey(palette: TankPalette) {
  return `${palette.body}:${palette.light}:${palette.dark}`
}
