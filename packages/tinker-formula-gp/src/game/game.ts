import { addBodyRain } from './rendering/bodyRain'
import { carPaintId } from './rules'
import type { FrontEndConfig } from './types'
import {
  sceneryRule,
  sceneryLevels,
  updateSceneryLevel,
  type SceneryLevels,
} from './rendering/track/sceneryLod'
import { DEFAULT_QUALITY, QUALITY, type QualityTier } from './rendering/quality'
import { applyDebugFlags } from '../lib/debug'
/** Engine core: owns the renderer, scene and fixed-timestep sim loop. `debug.ts`'s obcaudit patch must be installed on `THREE.Material.prototype` before any material is built. */

import * as THREE from 'three'

import {
  assets,
  type CarModel,
  type WheelSet,
} from 'tinker-share/models/vehicles/formula1'
import { Input } from '../lib/input'
import { Sky } from 'tinker-share/shaders/environment/atmosphericSky'
import { installAerialPerspective } from 'tinker-share/shaders/environment/aerialFog'
import { Lighting } from './rendering/lighting'
import { SkyPanorama } from './rendering/skyPanorama'
import { MountainPanorama } from './rendering/mountainPanorama'
import {
  DEFAULT_WEATHER_ID,
  WeatherController,
  type WeatherId,
} from './rendering/weather'
import { PostFX } from './rendering/postfx'
import { Circuit } from './rendering/track/circuit'
import {
  prewarmTextures,
  prewarmPlayerLivery,
} from './rendering/textures/prewarmTextures'
import {
  Environment,
  type EnvironmentDetail,
} from './rendering/track/environment'

import { OpponentField, type OpponentCar } from './car/opponents'

import { fullGrid, type GridEntry } from './car/teams'

import { CameraRig } from './rendering/cameras/rig'
import type { FollowTarget } from './rendering/cameras/types'

import type { HUD } from '../ui/hud'
import type { GameUI } from '../ui/gameUI'
import type { CarDot } from '../ui/hudTypes'

import { Particles } from './rendering/effects/particles'

import { EngineAudio } from '../lib/audio'
import { RaceSession } from './session'
import type { RaceSnapshot as SessionRaceSnapshot } from './types'

import { applyWakes } from './car/vehicle'
import { clamp } from 'tinker-share/lib/math'

const FIXED_DT = 1 / 60

/** Module-level scratch — nothing on the per-frame path may allocate. */
const _camVel = new THREE.Vector3()
const _camInvQ = new THREE.Quaternion()
const _fwd = new THREE.Vector3()
const _tmp = new THREE.Vector3()

/** Camera modes bolted to the car: onboard treatment (long shutter, vanishing-point smear). */
const ONBOARD_MODES = new Set(['chase', 'highChase', 'cockpit', 'bumper'])
/** Low external director shots that can clip into opponents or barriers. */
const LOW_DIRECTOR_MODES = new Set(['side', 'front', 'trackside'])
const AUTO_CAM_MODES = [
  'highChase',
  'chase',
  'cockpit',
  'bumper',
  'side',
  'front',
  'trackside',
] as const

// Screen-size tiers are measured in CSS pixels so they work across viewports.
const CAR_LOD_PX = [280, 160, 60]
const LOW_CAR_TIER = 2
/** Deadband on the tier boundaries — a car sitting on one must not flicker. */
const CAR_LOD_HYST = 1.15
/** Half the car's diagonal; the sphere the pixel size is measured from. */
const CAR_LOD_RADIUS = 2.6
/** Slack on the off-frustum cull: a hidden car casts no shadow, so the margin must exceed the furthest a shadow travels from its caster (5.7 m at 10 deg). */
const CAR_LOD_MARGIN = 14

/** Coarsest tier at which each `body:*` bucket still CASTS. A shadow is a silhouette, so only the shells and the tyres carry it. */
const BODY_SHADOW_LOD: Record<string, number> = {
  paint: 3,
  carbonMatte: 3,
  carbon: 3,
  cockpitTrim: 1,
  glass: 0,
  darkMetal: 1,
  exhaust: 0,
}

/** Metres past which nothing needs to cast. Must clear the CSM's last cascade box (~424 m reach plus headroom); the ladder is anchored to the CAMERA. */
const SHADOW_CAST_RANGE = 620

/** Front/side-first CubeCamera update order for time-sliced local car reflections. */
const CAR_CUBE_FACE_ORDER = [4, 0, 5, 1, 2, 3] as const
const CAR_CUBE_KEYS = [
  'paint',
  'paintSecondary',
  'accent',
  'carbon',
  'metal',
  'darkMetal',
  'titanium',
  'decal',
] as const

interface LODEntry {
  obj: THREE.Object3D
  tier: number
}

interface LODTable {
  closeParts: THREE.Object3D[]
  marbles: THREE.InstancedMesh[]
  casters: LODEntry[]
  set: WheelSet | null
}

/** Screen-size LOD and off-frustum culling for the cars. Parts are resolved by IDENTITY or `body:<bucket>` names, never by child order; the marble gate is `wheels.js`'s. */
class CarLOD {
  _tables: WeakMap<CarModel, LODTable>
  _frustum: THREE.Frustum
  _mat: THREE.Matrix4
  _sphere: THREE.Sphere
  tiers: number[]
  offscreen: number

  constructor() {
    this._tables = new WeakMap()
    this._frustum = new THREE.Frustum()
    this._mat = new THREE.Matrix4()
    this._sphere = new THREE.Sphere(
      new THREE.Vector3(),
      CAR_LOD_RADIUS + CAR_LOD_MARGIN,
    )
    this.tiers = [0, 0, 0, 0]
    this.offscreen = 0
  }

  _table(model: CarModel): LODTable {
    const cached = this._tables.get(model)
    if (cached) return cached
    const closeParts: THREE.Object3D[] = []
    const marbles: THREE.InstancedMesh[] = []
    const casters: LODEntry[] = []
    const addCaster = (
      o: THREE.Object3D | null | undefined,
      shadowTier: number,
    ): void => {
      if (o && o.castShadow) casters.push({ obj: o, tier: shadowTier })
    }
    const hideAtDistance = (obj: THREE.Object3D) => {
      closeParts.push(obj)
      addCaster(obj, 0)
    }

    for (const child of model.near.children) {
      const n = child.name || ''
      if (n.startsWith('body:')) {
        const bucket = n.slice(5)
        addCaster(child, BODY_SHADOW_LOD[bucket] ?? 3)
      }
    }

    const set = model.wheels
    if (set && set.wheels) {
      for (const w of set.wheels) {
        for (const o of w.spinGroup.children) {
          if (!(o instanceof THREE.Mesh)) continue
          if (o === w.marbles) {
            marbles.push(w.marbles)
            continue
          }
          if (o.material === w.tyreMat) {
            addCaster(o, 3)
            continue
          } // the tyre always draws
          if (o.material === w.discMat) {
            hideAtDistance(o)
            continue
          }
          // The visible sidewall band and rim stay inside the tyre shadow.
          addCaster(o, 1)
        }
        for (const o of w.steerPivot.children) {
          if (!(o instanceof THREE.Mesh) || o === w.blurPlane) continue
          hideAtDistance(o)
        }
      }
      // Suspension linkage: per-link aerofoils (high) or one merged mesh (low).
      for (const o of set.group.children)
        if (o instanceof THREE.Mesh) addCaster(o, 0)
    }

    const t: LODTable = { closeParts, marbles, casters, set }
    this._tables.set(model, t)
    return t
  }

  /** Requires current camera matrices; `heightPx` is viewport height in CSS pixels and `enabled` is false for `?lod=0`. */
  update(
    cars: readonly OpponentCar[],
    camera: THREE.PerspectiveCamera,
    heightPx: number,
    enabled = true,
  ): void {
    this.tiers[0] = this.tiers[1] = this.tiers[2] = this.tiers[3] = 0
    this.offscreen = 0
    // Pixels a 1 m object subtends at 1 m distance.
    const pxPerM = heightPx / (2 * Math.tan((camera.fov * Math.PI) / 360))
    this._frustum.setFromProjectionMatrix(
      this._mat.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    )

    for (const car of cars) {
      const model = car.model
      const group = model.group
      this._sphere.center.copy(group.position)
      if (enabled && !this._frustum.intersectsSphere(this._sphere)) {
        group.visible = false
        this.offscreen++
        continue
      }
      group.visible = true

      let tier = 0
      if (enabled) {
        const dist = Math.max(1e-3, group.position.distanceTo(camera.position))
        const px = (2 * CAR_LOD_RADIUS * pxPerM) / dist
        const cur = (model as CarModel & { __lodTier?: number }).__lodTier ?? 0
        tier =
          px >= CAR_LOD_PX[0]
            ? 0
            : px >= CAR_LOD_PX[1]
              ? 1
              : px >= CAR_LOD_PX[2]
                ? 2
                : 3
        if (tier > cur && px > CAR_LOD_PX[cur] / CAR_LOD_HYST) tier = cur
        else if (tier < cur && px < CAR_LOD_PX[tier] * CAR_LOD_HYST) tier = cur
      }
      ;(model as CarModel & { __lodTier?: number }).__lodTier = tier
      this.tiers[tier]++
      const far = model.far
      const showLow = far !== undefined && tier >= LOW_CAR_TIER
      model.near.visible = !showLow
      if (far) far.group.visible = showLow
      const table = this._table(showLow ? far : model)
      const showCloseParts = model.detail === 'high' || tier === 0
      for (const part of table.closeParts) part.visible = showCloseParts
      const pickup = table.set ? table.set.pickup > 0.02 : false
      for (const m of table.marbles) m.visible = tier === 0 && pickup

      // SHADOW LOD: a shadow only needs the silhouette, so casters use a coarser ladder than the parts that are drawn.
      const inRange =
        !enabled ||
        group.position.distanceTo(camera.position) < SHADOW_CAST_RANGE
      const casters = table.casters
      for (const c of casters) c.obj.castShadow = inRange && tier <= c.tier
    }
  }

  /** Restore the near models before the warm-up render passes. */
  forceFull(cars: readonly OpponentCar[]): void {
    for (const car of cars) {
      const table = this._table(car.model)
      car.model.group.visible = true
      car.model.near.visible = true
      if (car.model.far) car.model.far.group.visible = false
      ;(car.model as CarModel & { __lodTier?: number }).__lodTier = 0
      for (const part of table.closeParts) part.visible = true
      const pickup = table.set ? table.set.pickup > 0.02 : false
      for (const m of table.marbles) m.visible = pickup
      const casters = table.casters
      for (const c of casters) c.obj.castShadow = true
    }
  }
}

// An InstancedMesh has one bounding sphere, so instancing a set across the circuit makes it uncullable: split, don't merge.

/** Below this a mesh is already cheap enough that another draw call costs more. */
const CHUNK_MIN_TRIS = 12000
/** Target triangles per chunk: triangle savings flatten over a wide range while draw-call cost grows linearly with chunk count. */
const CHUNK_TARGET_TRIS = 16000
const CHUNK_MAX = 14
/** Metres of bounding-sphere slack: vertex-shader displacement (crowd bob, grass, tree sway) pops an exact bound at the frustum edge. */
// KNOWN COST: the CSM's last cascade box only fits its frustum slice, so far structures lose their self-shadow; a fifth cascade in lighting.js would fix it.
const CHUNK_PAD = 6

// Preserve gameplay objects, animated flags and invisible audio proxies.
const CHUNK_PROTECT = /StartLight|Flag/i

const _bsA = new THREE.Sphere()
const _boxA = new THREE.Box3()
const _vA = new THREE.Vector3()
const _mA = new THREE.Matrix4()

interface NumericArray {
  readonly length: number
  [index: number]: number
}

interface WorldChunk {
  mesh: THREE.Mesh | THREE.InstancedMesh
  sphere: THREE.Sphere
  lod?: SceneryLevels
  range: number
  fadeDepth?: number
  shadow: number
}

interface ChunkWorldResult {
  chunks: WorldChunk[]
  replaced: number
  before: number
  after: number
  log: string[]
}

/** Bucket `n` items by XZ centroid into `want` cells with a uniform grid, not a k-d tree: most cells of a 4.8 km ribbon are empty, so it is O(n). */
function bucketXZ(
  n: number,
  cx: Float32Array,
  cz: Float32Array,
  want: number,
  cellWidth?: number,
): Uint32Array[] | null {
  if (cellWidth) {
    // Do not merge isolated cells across the circuit just to meet a triangle budget.
    const cells = new Map<string, number[]>()
    for (let i = 0; i < n; i++) {
      const key =
        Math.floor(cx[i] / cellWidth) + ',' + Math.floor(cz[i] / cellWidth)
      let cell = cells.get(key)
      if (!cell) cells.set(key, (cell = []))
      cell.push(i)
    }
    return cells.size > 1
      ? Array.from(cells.values(), (cell) => Uint32Array.from(cell))
      : null
  }
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity
  for (let i = 0; i < n; i++) {
    if (cx[i] < minX) minX = cx[i]
    if (cx[i] > maxX) maxX = cx[i]
    if (cz[i] < minZ) minZ = cz[i]
    if (cz[i] > maxZ) maxZ = cz[i]
  }
  const span = Math.max(maxX - minX, maxZ - minZ, 1)
  // Seed from the ribbon's own scale, then coarsen until the bucket count is inside budget.
  let cell = Math.max(24, span / Math.max(2, Math.sqrt(want) * 3))
  let out: number[][] | null = null
  for (let guard = 0; guard < 12; guard++) {
    const map = new Map<number, number[]>()
    const cols = Math.max(1, Math.ceil(span / cell) + 1)
    for (let i = 0; i < n; i++) {
      const gx = ((cx[i] - minX) / cell) | 0
      const gz = ((cz[i] - minZ) / cell) | 0
      const key = gz * cols + gx
      let list = map.get(key)
      if (!list) map.set(key, (list = []))
      list.push(i)
    }
    out = [...map.values()]
    if (out.length <= want) break
    cell *= 1.7
  }
  if (!out || out.length < 2) return null

  // A grid over a ribbon leaves many nearly empty cells, each still costing a draw call: fold small cells into their nearest neighbour.
  const floor = Math.max(1, (n / want) * 0.25)
  const cen = out.map((l) => {
    let x = 0,
      z = 0
    for (const i of l) {
      x += cx[i]
      z += cz[i]
    }
    return [x / l.length, z / l.length]
  })
  for (;;) {
    if (out.length <= 2) break
    let worst = -1
    for (let i = 0; i < out.length; i++) {
      if (out[i].length >= floor) continue
      if (worst < 0 || out[i].length < out[worst].length) worst = i
    }
    if (worst < 0) break
    let best = -1,
      bestD = Infinity
    for (let i = 0; i < out.length; i++) {
      if (i === worst) continue
      const dx = cen[i][0] - cen[worst][0],
        dz = cen[i][1] - cen[worst][1]
      const d = dx * dx + dz * dz
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    const a = out[best].length,
      b = out[worst].length
    cen[best] = [
      (cen[best][0] * a + cen[worst][0] * b) / (a + b),
      (cen[best][1] * a + cen[worst][1] * b) / (a + b),
    ]
    out[best] = out[best].concat(out[worst])
    out.splice(worst, 1)
    cen.splice(worst, 1)
  }
  if (out.length < 2) return null
  return out.map((l) => Uint32Array.from(l))
}

function isInstancedBufferAttribute(
  a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): a is THREE.InstancedBufferAttribute {
  return (
    (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute === true
  )
}

function shareGeometry(
  src: THREE.BufferGeometry,
  index: THREE.BufferAttribute | null,
  instancePick: Uint32Array | null,
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  if (index !== null) g.setIndex(index)
  else if (src.index) g.setIndex(src.index)
  for (const name in src.attributes) {
    const a = src.attributes[name]
    if (isInstancedBufferAttribute(a) && instancePick) {
      const it = a.itemSize
      const Ctor = a.array.constructor as unknown as new (
        n: number,
      ) => NumericArray
      const dst = new Ctor(instancePick.length * it)
      for (let k = 0; k < instancePick.length; k++) {
        const s = instancePick[k] * it
        for (let c = 0; c < it; c++) dst[k * it + c] = a.array[s + c]
      }
      const na = new THREE.InstancedBufferAttribute(
        dst as unknown as THREE.TypedArray,
        it,
        a.normalized,
      )
      na.setUsage(a.usage)
      g.setAttribute(name, na)
    } else {
      g.setAttribute(name, a) // shared — one GPU upload for every chunk
    }
  }
  return g
}

function boundsFromIndex(
  position: THREE.BufferAttribute,
  index: Uint32Array,
  out: THREE.Box3,
): THREE.Box3 {
  out.makeEmpty()
  for (let i = 0; i < index.length; i++) {
    const v = index[i] * 3
    _vA.set(position.array[v], position.array[v + 1], position.array[v + 2])
    out.expandByPoint(_vA)
  }
  return out
}

/** Split one oversized mesh; null if it is not a safe or worthwhile candidate. */
function chunkMesh(
  mesh: THREE.Mesh | THREE.InstancedMesh,
): (THREE.Mesh | THREE.InstancedMesh)[] | null {
  const geo = mesh.geometry
  const mat = mesh.material
  if (!geo || !mat || Array.isArray(mat)) return null // multi-material groups
  if (geo.groups && geo.groups.length > 1) return null
  if (geo.morphAttributes && Object.keys(geo.morphAttributes).length)
    return null
  if (mat.transparent) return null // splitting reorders blending
  const pos = geo.attributes.position as THREE.BufferAttribute | undefined
  if (!pos) return null

  const baseTris = (geo.index ? geo.index.count : pos.count) / 3

  if (mesh instanceof THREE.InstancedMesh) {
    const n = mesh.count
    const rule = sceneryRule(mesh)
    if (!rule && (n < 16 || baseTris * n < CHUNK_MIN_TRIS)) return null
    const cx = new Float32Array(n),
      cz = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      mesh.getMatrixAt(i, _mA)
      cx[i] = _mA.elements[12]
      cz[i] = _mA.elements[14]
    }
    const want = Math.min(
      CHUNK_MAX,
      Math.max(2, Math.round((baseTris * n) / CHUNK_TARGET_TRIS)),
    )
    const buckets = bucketXZ(n, cx, cz, want, rule?.cell)
    if (!buckets) return null

    const out: THREE.InstancedMesh[] = []
    for (const pick of buckets) {
      const g = shareGeometry(geo, null, pick)
      const im = new THREE.InstancedMesh(g, mat, pick.length)
      for (let k = 0; k < pick.length; k++) {
        mesh.getMatrixAt(pick[k], _mA)
        im.setMatrixAt(k, _mA)
      }
      im.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) {
        const src = mesh.instanceColor.array
        const dst = new Float32Array(pick.length * 3)
        for (let k = 0; k < pick.length; k++) {
          dst[k * 3] = src[pick[k] * 3]
          dst[k * 3 + 1] = src[pick[k] * 3 + 1]
          dst[k * 3 + 2] = src[pick[k] * 3 + 2]
        }
        im.instanceColor = new THREE.InstancedBufferAttribute(dst, 3)
        im.instanceColor.needsUpdate = true
      }
      im.computeBoundingSphere()
      if (im.boundingSphere) im.boundingSphere.radius += CHUNK_PAD
      out.push(im)
    }
    return out
  }

  if (baseTris < CHUNK_MIN_TRIS) return null
  const nTris = baseTris | 0
  const idx = geo.index
  const cx = new Float32Array(nTris),
    cz = new Float32Array(nTris)
  const px = pos.array
  const at = (t: number, c: number): number =>
    idx ? idx.getX(t * 3 + c) : t * 3 + c
  for (let t = 0; t < nTris; t++) {
    const a = at(t, 0) * 3,
      b = at(t, 1) * 3,
      c = at(t, 2) * 3
    cx[t] = (px[a] + px[b] + px[c]) / 3
    cz[t] = (px[a + 2] + px[b + 2] + px[c + 2]) / 3
  }
  const want = Math.min(
    CHUNK_MAX,
    Math.max(2, Math.round(nTris / CHUNK_TARGET_TRIS)),
  )
  const buckets = bucketXZ(nTris, cx, cz, want)
  if (!buckets) return null

  const out: THREE.Mesh[] = []
  for (const pick of buckets) {
    const index = new Uint32Array(pick.length * 3)
    for (let k = 0; k < pick.length; k++) {
      index[k * 3] = at(pick[k], 0)
      index[k * 3 + 1] = at(pick[k], 1)
      index[k * 3 + 2] = at(pick[k], 2)
    }
    const g = shareGeometry(geo, new THREE.BufferAttribute(index, 1), null)
    // three's computeBoundingSphere ignores the index and returns the parent mesh's bounds — the uncullability this split fixes.
    boundsFromIndex(pos, index, _boxA)
    g.boundingBox = _boxA.clone()
    g.boundingSphere = _boxA.getBoundingSphere(new THREE.Sphere())
    g.boundingSphere.radius += CHUNK_PAD
    out.push(new THREE.Mesh(g, mat))
  }
  return out
}

/** Re-chunk every oversized static mesh under `roots`, in place. Returns the static world meshes with world-space bounding spheres for the shadow gate. */
function chunkWorld(roots: readonly THREE.Object3D[]): ChunkWorldResult {
  const chunks: WorldChunk[] = []
  const log: string[] = []
  let replaced = 0,
    before = 0,
    after = 0
  for (const root of roots) {
    root.updateMatrixWorld(true)
    const jobs: THREE.Mesh[] = []
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      if (!o.visible || !o.parent?.visible) return
      let cur: THREE.Object3D | null = o
      while (cur && cur !== root.parent) {
        if (CHUNK_PROTECT.test(cur.name || '')) return
        cur = cur.parent
      }
      jobs.push(o)
    })
    for (const o of jobs) {
      before++
      const parts = chunkMesh(o)
      if (!parts) {
        after++
        continue
      }
      replaced++
      after += parts.length
      log.push(
        `${o.name || '?'}${o instanceof THREE.InstancedMesh ? `[${o.count}]` : ''}->${parts.length}`,
      )
      for (const p of parts) {
        p.name = o.name
        p.position.copy(o.position)
        p.quaternion.copy(o.quaternion)
        p.scale.copy(o.scale)
        p.castShadow = o.castShadow
        p.receiveShadow = o.receiveShadow
        p.renderOrder = o.renderOrder
        p.layers.mask = o.layers.mask
        p.userData = o.userData
        p.frustumCulled = true
        p.matrixAutoUpdate = o.matrixAutoUpdate
        o.parent?.add(p)
      }
      o.parent?.remove(o)
    }
  }
  // Second walk: cache a WORLD-space bounding sphere so the per-frame caster gate is a distance compare and never touches matrices.
  for (const root of roots) {
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const rule = o instanceof THREE.InstancedMesh ? sceneryRule(o) : undefined
      const fadeDepth = o.userData.fadeDepth as number | undefined
      if (!o.castShadow && !rule && !fadeDepth) return
      // Measure an InstancedMesh through its own `boundingSphere`, not the geometry's: the geometry's covers one instance at the local origin.
      let local: THREE.Sphere | null = null
      if (o instanceof THREE.InstancedMesh) {
        if (!o.boundingSphere) o.computeBoundingSphere()
        local = o.boundingSphere
      } else if (o.geometry) {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere()
        local = o.geometry.boundingSphere
      }
      if (!local) return
      chunks.push({
        mesh: o,
        lod: sceneryLevels(o, rule),
        range: rule?.range ?? Infinity,
        fadeDepth,
        shadow: o.castShadow ? (rule?.shadow ?? SHADOW_CAST_RANGE) : 0,
        sphere: _bsA.copy(local).clone().applyMatrix4(o.matrixWorld),
      })
    })
  }
  return { chunks, replaced, before, after, log }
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
  castersGated: number
}

export class Engine {
  container: HTMLElement
  opts: EngineOptions
  running: boolean
  frozen: boolean
  accumulator: number
  simTime: number
  frame: number
  lastTime: number
  ready: boolean

  stats: EngineStats

  renderer!: THREE.WebGLRenderer
  scene!: THREE.Scene
  camera!: THREE.PerspectiveCamera
  fog: THREE.FogExp2 | null

  sky!: Sky
  skyPanorama!: SkyPanorama
  mountainPanorama!: MountainPanorama
  lighting!: Lighting
  weather!: WeatherController
  private readonly rainFlows: THREE.Vector3[] = []
  postfx!: PostFX

  circuit!: Circuit
  environment!: Environment
  entries!: ReturnType<typeof fullGrid>
  field!: OpponentField
  player!: OpponentCar

  input!: Input
  rig!: CameraRig
  /** The live follow target handed to the rig — the same object it holds. */
  _target!: FollowTarget
  hud!: HUD
  particles!: Particles
  audio!: EngineAudio
  session!: RaceSession

  /** Screen-size car LOD. `?lod=0` disables it for A/B measurement. */
  carLod: CarLOD
  lodEnabled: boolean
  private readonly frameTimes = new Float64Array(60)
  private frameTimeSum = 0
  private frameCount = 0
  private selectedLivery = 0
  private mirrorTarget?: THREE.WebGLRenderTarget
  private readonly mirrorCamera = new THREE.PerspectiveCamera(18, 6, 0.4, 1500)
  private carCubeRT?: THREE.WebGLCubeRenderTarget
  private carCubeCam?: THREE.CubeCamera
  private carCubeFace = 0
  private carCubeSettled = 0
  private carCubeLastS = -999
  private carCubeWeather = ''
  private carCubeModel?: CarModel
  private readonly hudRows: SessionRaceSnapshot['standings'] = []
  private readonly hudDots: CarDot[] = []
  readonly lifetime = new AbortController()
  /** Previous frame's camera position — the motion-blur / TAA cut detector. */
  _prevCamPos: THREE.Vector3
  _camCut: boolean
  /** Auto-director view: randomly hops between the other camera modes. */
  _autoCam = false
  _autoCamTimer = 0
  _prevDifficulty = ''

  _worldChunks: WorldChunk[]
  /** Latched by the first manual shift. */
  /** `?fogk=` extinction scale. */
  _fogK: number | undefined
  /** `?fogh=` aerosol scale height. */
  _fogH: number | undefined
  /** The resize listener, so `dispose()` can remove it. */
  _onResize: () => void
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
    this.simTime = 0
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
      castersGated: 0,
    }
    this.carLod = new CarLOD()
    this.lodEnabled = true

    this._prevCamPos = new THREE.Vector3()
    this._camCut = true

    this.fog = null
    this._worldChunks = []
    this._fogK = undefined
    this._fogH = undefined
    this._raf = null
    this._onResize = () => this.resize()
  }

  async init(config?: FrontEndConfig): Promise<this> {
    installAerialPerspective()
    await this.ui.loadingStep('loadingRenderer')
    if (config) this.quality = config.quality
    const width = this.container.clientWidth || window.innerWidth
    const height = this.container.clientHeight || window.innerHeight

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false, // SMAA in the post stack does this better
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
      alpha: false,
    })
    this.renderer.setPixelRatio(this.renderRatio(width, height))
    this.renderer.setSize(width, height)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // Tone mapping belongs to PostFX: three only applies `renderer.toneMapping` when drawing to the canvas, so ACESFilmic here double-maps anything drawn straight to screen. `toneMappingExposure` remains the shared scalar lighting.js meters into.
    this.renderer.toneMapping = THREE.NoToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.shadowMap.enabled = true
    // PCFSoftShadowMap is deprecated in three r185 and falls back to PCFShadowMap, so ask for what we get; lighting.js runs its own cascaded PCSS kernel.
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.shadowMap.autoUpdate = true
    this.renderer.info.autoReset = false
    assets.attachRenderer(this.renderer)

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.25, 6000)
    this.camera.position.set(0, 3, 10)

    await this.ui.loadingStep('loadingLighting')
    const defaultTimeOfDay = this.opts.timeOfDay ?? 15.2
    this.sky = new Sky({
      timeOfDay: defaultTimeOfDay,
      northOffset: 118,
      cloudSeed: Math.floor(Math.random() * 1_000_000),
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
    const useLiveSky =
      new URLSearchParams(location.search).get('livesky') === '1'
    this.sky.mesh.visible = useLiveSky
    this.scene.add(this.sky.mesh)
    this.skyPanorama = new SkyPanorama(this.sky)
    this.skyPanorama.mesh.visible = !useLiveSky
    this.scene.add(this.skyPanorama.mesh)
    this.mountainPanorama = new MountainPanorama(
      this.sky,
      this.renderer.capabilities.maxTextureSize,
    )
    this.scene.add(this.mountainPanorama.mesh)
    this.lighting = new Lighting(this.renderer, this.scene, this.sky, {
      mapSizes: QUALITY[this.quality].shadows,
    })
    this.lighting.setCamera(this.camera) // cascaded shadows are fitted to the view frustum
    this.weather = new WeatherController(
      this.scene,
      this.camera,
      this.sky,
      this.lighting,
      defaultTimeOfDay,
      {
        getCars: () => this.field?.activeCars ?? [],
        getCircuit: () => this.circuit,
      },
    )
    this.weather.apply(config?.weather ?? DEFAULT_WEATHER_ID, true)
    if (!useLiveSky) this.skyPanorama.bake(this.renderer)
    this.mountainPanorama.bake(
      this.renderer,
      this.weather.id,
      this.lighting.aerialBrightness,
      Math.random() * 100,
    )

    this.fog = new THREE.FogExp2(0x9fb6cf, 0.00085)
    this.scene.fog = this.fog

    await this.ui.loadingStep('loadingTextures')
    const player = {
      driver: config?.driver ?? 0,
      livery: config ? carPaintId(config.livery, config.palette) : 0,
    }
    await prewarmTextures(player, (completed, total) =>
      this.ui.loadingProgress(completed, total),
    )
    this.lifetime.signal.throwIfAborted()

    await this.ui.loadingStep('loadingLayout')
    this.circuit = new Circuit({ trackId: config?.trackId })
    this.circuit.prepareLayout()
    await this.ui.loadingStep('buildingCircuit')
    this.environment = new Environment(this.circuit, {
      detail: this.opts.detail ?? 'high',
    })
    this.scene.add(this.circuit.build())
    const envGroup = await this.environment.build((step) =>
      this.ui.loadingStep(step),
    )
    this.scene.add(envGroup)
    this.lighting.setTowerLights(
      this.environment.floodlightSpots,
      this.environment.floodlightMats,
    )

    // Split track-wide meshes so the frustum and shadow cascades can reject them; `?chunk=0` skips it.
    this._worldChunks = []
    if (new URLSearchParams(location.search).get('chunk') !== '0') {
      await this.ui.loadingStep('loadingCulling')
      const r = chunkWorld([this.circuit.group, envGroup])
      this._worldChunks = r.chunks
      this.stats.worldChunks = r.after
      console.info(
        `[formula] world chunking: split ${r.replaced} oversized meshes; ` +
          `static world meshes ${r.before} -> ${r.after}, ${r.chunks.length} shadow casters gated per frame`,
      )
      if (new URLSearchParams(location.search).get('chunk') === 'log')
        console.info('[formula] chunked: ' + r.log.join(' '))
    }

    this.environment.dryWeatherSpectators.visible = !this.weather.isWet

    // Freeze static circuit and scenery transforms so Three.js skips recursive matrix updates every frame.
    for (const root of [this.circuit.group, envGroup]) {
      root.updateMatrixWorld(true)
      root.traverse((node) => {
        node.matrixAutoUpdate = false
        node.matrixWorldAutoUpdate = false
      })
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
    this.postfx = new PostFX(this.renderer, this.scene, this.camera, {
      quality: this.quality,
    })
    this.postfx.rainGrade = this.weather.isWet
    // FX hook: soft-particle depth fade reads the GTAO G-buffer; heat haze needs the renderer to blit the framebuffer.
    this.particles.attachRenderer(this.renderer, this.camera, this.postfx)
    await this.ui.loadingStep('loadingSession')
    if (config) this.session.beginConfiguredSession(config)
    else this.session.beginSession('race', { formation: false })
    applyDebugFlags(this)

    this._bindEvents()
    // Sync renderer, camera, postFX and HUD if the window was resized while loading.
    this.resize()

    this.field.syncModels()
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
    if (car === this.player) {
      addBodyRain(car.model.driver.hands.material, flow, true)
    }
    for (const model of [car.model, car.model.far]) {
      if (!model) continue
      const materials = model.materials
      for (const material of [
        materials.paint,
        materials.paintSecondary,
        materials.accent,
        materials.carbon,
        materials.carbonMatte,
        materials.cockpitTrim,
      ]) {
        addBodyRain(material, flow)
      }
    }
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
      this.postfx.releaseObject(car.model.group)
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

  private renderRatio(width: number, height: number) {
    const { ratio, pixels } = QUALITY[this.quality]
    return Math.min(
      window.devicePixelRatio || 1,
      this.opts.maxPixelRatio ?? 2,
      ratio,
      Math.sqrt(pixels / (width * height)),
    )
  }

  setWeather(weather: WeatherId): void {
    this.weather.apply(weather, true)
    if (this.environment)
      this.environment.dryWeatherSpectators.visible = !this.weather.isWet
    this.sky.time = Math.random() * 18000
    this.sky.update(0)
    if (this.skyPanorama?.mesh.visible) this.skyPanorama.bake(this.renderer)
    this.mountainPanorama?.bake(
      this.renderer,
      this.weather.id,
      this.lighting.aerialBrightness,
    )
    if (this.particles) this.particles.wet = this.weather.isWet
    if (this.postfx) this.postfx.rainGrade = this.weather.isWet
    this.postfx?.resetHistory()
  }

  setQuality(name: QualityTier): void {
    this.quality = name
    const sizes = QUALITY[name].shadows
    this.lighting.mapSizes = sizes
    this.lighting.cascadeLights.forEach((light, i) => {
      const size = sizes[i]
      light.shadow.mapSize.set(size, size)
      light.shadow.map?.setSize(size, size)
      light.shadow.needsUpdate = true
    })
    this.postfx.setQuality(name)
    this.resize()
    this.postfx.resetHistory()
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth
    const h = this.container.clientHeight || window.innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.renderRatio(w, h))
    this.renderer.setSize(w, h)
    this.postfx.setSize(w, h)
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
    }
    this.session.update(dt)

    for (const c of this.field.activeCars)
      this.particles.driveFromCar(c, dt, this.circuit)
    this.particles.update(dt)

    this.simTime += dt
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
    this._target.speed = THREE.MathUtils.lerp(
      this.player.previousSpeed,
      player.speed,
      alpha,
    )
    const diff = this.session.difficulty
    if (diff !== this._prevDifficulty) {
      // Entering auto watch defaults to the auto-director view.
      this._autoCam = diff === 'auto'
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

    // Car LOD is the largest frame-budget item: it must run after the camera is final (the tier is a pixel size) and before shadow cascades are fitted.
    this.carLod.update(
      this.field.activeCars,
      this.camera,
      this.renderer.domElement.height / this.renderer.getPixelRatio(),
      this.lodEnabled,
    )
    this.field.syncModelParts(alpha)

    this._updateWorldLod()

    this.lighting.update(dt, player.position)
    if (!this.frozen) this.weather.update(dt)

    // A hard cut (restage or rig.snap) teleports the camera while TAA history and motion blur still describe the old view; detect it from camera displacement.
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

    // The aerial fog shader uses density times aerialStrength as extinction.
    const sunUp = clamp(this.sky.sunDirection.y, 0, 1)
    if (this.fog) {
      this.weather.fogColor(this.sky.skyColour(), this.fog.color)
      this.fog.density = this.weather.fogDensity(sunUp, this._fogK ?? 1)
    }
    if (this._fogH) this.lighting.aerialHeightScale = this._fogH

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
    this.rig.setMode(modes[Math.floor(Math.random() * modes.length)], true)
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

  _updateWorldLod(): void {
    const chunks = this._worldChunks
    if (!chunks || !chunks.length) return
    const p = this.camera.position
    const shadowScale = QUALITY[this.quality].sceneryScale
    const scale = Math.max(1, 55 / this.camera.fov) * shadowScale
    let gated = 0
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]
      const distance = Math.max(
        0,
        c.sphere.center.distanceTo(p) - c.sphere.radius,
      )
      if (c.fadeDepth) {
        const center = _vA
          .copy(c.sphere.center)
          .applyMatrix4(this.camera.matrixWorldInverse)
        c.mesh.visible = -center.z - c.sphere.radius < c.fadeDepth + CHUNK_PAD
        continue
      }
      if (c.range !== Infinity) {
        c.mesh.visible =
          distance < c.range * scale * (c.mesh.visible ? 1.05 : 0.95)
      }
      if (c.lod && c.mesh.visible)
        updateSceneryLevel(c.mesh, c.lod, distance / scale)
      if (!c.shadow) continue
      const on =
        distance <
        Math.min(
          SHADOW_CAST_RANGE,
          c.shadow * shadowScale * (c.mesh.castShadow ? 1.05 : 0.95),
        )
      if (c.mesh.castShadow !== on) c.mesh.castShadow = on
      if (!on) gated++
    }
    this.stats.castersGated = gated
  }

  private updateMirrors(): void {
    const model = this.player.model
    const glass = model.materials.glass
    const active = this.rig.mode === 'cockpit' && !this.rig.lookBack
    if (!active) {
      if (glass.emissiveMap) {
        glass.emissiveMap = null
        glass.emissive.setHex(0)
        glass.envMapIntensity = 1
        glass.needsUpdate = true
      }
      return
    }
    if (glass.emissiveMap && this.frame % 2) return

    const target = (this.mirrorTarget ??= new THREE.WebGLRenderTarget(576, 96, {
      type: THREE.HalfFloatType,
    }))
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
    const shadows = renderer.shadowMap.autoUpdate
    try {
      car.visible = false
      if (visor) visor.visible = false
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(target)
      renderer.render(this.scene, camera)
    } finally {
      renderer.setRenderTarget(previous)
      renderer.shadowMap.autoUpdate = shadows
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

  private updateCarEnvProbe(): void {
    const model = this.player?.model
    if (!model) return

    if (!this.carCubeRT || !this.carCubeCam) {
      this.carCubeRT = new THREE.WebGLCubeRenderTarget(192, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
      })
      this.carCubeCam = new THREE.CubeCamera(0.46, 700, this.carCubeRT)
    }

    if (this.carCubeModel !== model) {
      this.carCubeModel = model
      const tex = this.carCubeRT.texture
      for (const key of CAR_CUBE_KEYS) {
        const mat = model.materials[key]
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.envMap = tex
          mat.needsUpdate = true
        }
      }
      this.carCubeSettled = 0
    }

    const s = this.player.vehicle.trackS
    const weatherId = this.weather.id
    const teleported =
      !this.carCubeSettled || Math.abs(s - this.carCubeLastS) > 90
    const weatherChanged = this.carCubeWeather !== weatherId
    const still =
      !teleported &&
      !weatherChanged &&
      Math.abs(s - this.carCubeLastS) < 0.05 &&
      this.carCubeSettled >= 6
    if (still) return

    const cubeCam = this.carCubeCam
    const carGroup = model.group
    cubeCam.position.copy(carGroup.position)
    cubeCam.position.y += 1.04

    const renderer = this.renderer
    const prevTarget = renderer.getRenderTarget()
    const prevShadows = renderer.shadowMap.autoUpdate
    const prevCarVis = carGroup.visible
    try {
      carGroup.visible = false
      renderer.shadowMap.autoUpdate = false
      if (teleported) {
        cubeCam.update(renderer, this.scene)
        this.carCubeFace = 0
        this.carCubeSettled = 6
      } else {
        cubeCam.updateMatrixWorld(true)
        const face = CAR_CUBE_FACE_ORDER[this.carCubeFace]
        this.carCubeFace = (this.carCubeFace + 1) % 6
        renderer.setRenderTarget(this.carCubeRT, face)
        renderer.render(
          this.scene,
          cubeCam.children[face] as THREE.PerspectiveCamera,
        )
        this.carCubeSettled = Math.min(6, this.carCubeSettled + 1)
      }
    } finally {
      renderer.setRenderTarget(prevTarget)
      renderer.shadowMap.autoUpdate = prevShadows
      carGroup.visible = prevCarVis
    }
    if (weatherChanged) this.carCubeSettled = 1
    this.carCubeLastS = s
    this.carCubeWeather = weatherId
  }

  render(dt: number): void {
    const t0 = performance.now()
    this.renderer.info.reset()
    const cockpit = this.rig.mode === 'cockpit' && !this.rig.lookBack
    for (const car of this.field.activeCars) {
      const flow = this.rainFlows[car.index]
      flow.z = cockpit && car === this.player ? 0 : 1
      const speed = car === this.player ? this._target.speed : car.vehicle.speed
      flow.y = this.weather.isWet ? clamp(speed / 75, 0, 1) : -1
      if (this.weather.isWet) flow.x += dt * (0.75 + flow.y * 0.95)
    }
    this.updateMirrors()
    this.updateCarEnvProbe()
    this.weather.beforeRender(this.renderer, dt)
    this.postfx.setLensRain(this.rig.mode === 'cockpit', this._target.speed)
    this.postfx.render(dt)
    this.stats.drawCalls = this.renderer.info.render.calls
    this.stats.triangles = this.renderer.info.render.triangles
    this.stats.renderMs = performance.now() - t0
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
    if (this.audio.ctx) void this.audio.resume()
    this.lastTime = performance.now()
    const loop = (now: number): void => {
      if (!this.running) return
      this._raf = requestAnimationFrame(loop)
      // rAF's `now` and `performance.now()` at start() can disagree by a frame after a resume, producing a negative dt.
      let dt = (now - this.lastTime) / 1000
      this.lastTime = now
      if (!(dt > 0)) dt = FIXED_DT
      if (dt > 0.25) dt = 0.25

      const times = this.frameTimes
      const slot = this.frameCount++ % times.length
      this.frameTimeSum += dt - times[slot]
      times[slot] = dt
      this.stats.fps =
        Math.min(this.frameCount, times.length) / this.frameTimeSum

      this.accumulator = Math.min(this.accumulator + dt, 5 * FIXED_DT)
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
      this.updateVisuals(dt, interpolate ? this.accumulator / FIXED_DT : 1)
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

  /** Await pending PMREM work and force shader compilation. */
  async settle(step?: (message: string) => Promise<void>): Promise<void> {
    await step?.('loadingShaders')
    this.lighting.refreshEnvironment()
    // Warm-up passes render the near models.
    this.carLod.forceFull(this.field.activeCars)
    try {
      await this.renderer.compileAsync(this.scene, this.camera)
    } catch {
      this.renderer.compile(this.scene, this.camera)
    }
    await step?.('loadingWarmup')
    this.postfx.render(FIXED_DT)
    this.postfx.render(FIXED_DT)
    await new Promise((r) => setTimeout(r, 0))
  }

  dispose(opts?: { keepUI?: boolean }): void {
    if (this.lifetime.signal.aborted) return
    this.pause()
    this.ready = false
    this.lifetime.abort()
    if (window.FORMULA_ENGINE === this) delete window.FORMULA_ENGINE
    this.mirrorTarget?.dispose()
    this.carCubeRT?.dispose()
    this.rig.dispose()
    window.removeEventListener('resize', this._onResize)
    this.input.dispose()
    this.hud.dispose()
    if (!opts?.keepUI) this.ui.destroy()
    this.particles.dispose()
    this.audio.dispose()
    this.field.dispose()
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
