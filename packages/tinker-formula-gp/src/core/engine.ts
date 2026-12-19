/**
 * FORMULA GP — engine core.
 *
 * Owns the renderer, scene, fixed-timestep sim loop and the `window.__FORMULA__`
 * capture contract: `ready`, `pause()`, `resume()`, `renderFrame(i)` (one
 * 1/60 step), `capture(shot, frame)` (async, deterministic pose), `settle()`
 * (PMREM + shader compile). Shots: chase, cockpit, tv, beauty, wide, grid, wheel, front, hud.
 * `?obcaudit=1` lives in `main.ts`: its onBeforeCompile patch must be installed
 * on `THREE.Material.prototype` before any material is built.
 */

import * as THREE from 'three'

import { assets, type CarModel, type WheelSet } from 'tinker-share/models/vehicles/formula1'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import { Input } from './input'
import { Sky } from '../render/sky'
import { Lighting } from '../render/lighting'
import { PostFX } from '../render/postfx'
import { Circuit, laneOffset } from '../track/circuit'
import { Environment, type EnvironmentDetail } from '../track/environment'

import { OpponentField, AIDriver, type OpponentCar } from '../ai/opponents'

import { fullGrid } from '../car/teams'

import { CameraRig, type FollowTarget } from '../camera/cameras'

import { HUD, type RaceSnapshot as HudRaceSnapshot } from '../hud/hud'

import { Particles, type ParticleCar } from '../fx/particles'

import { EngineAudio } from '../audio/engine'
import { Weather } from '../weather/weather'
import { RaceSession, type RaceSnapshot as SessionRaceSnapshot, type RaceCar } from '../game/race'

import { applyWakes } from '../physics/vehicle'
import { clamp } from 'tinker-share/lib/math'

const FIXED_DT = 1 / 60

/** Module-level scratch — nothing on the per-frame path may allocate. */
const _camVel = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _tmp = new THREE.Vector3()

/** Camera modes bolted to the car: onboard treatment (long shutter, vanishing-point smear). */
const ONBOARD_MODES = new Set(['chase', 'cockpit', 'halo', 'bumper'])

// --- DETERMINISTIC CAPTURE ---
// Drivers hold PRNG streams and the sim runs before the harness pauses it, so
// capture N+1 inherits capture N's state unless it is restored from a snapshot
// banked at the end of `init()`.
/** Keys never followed: shared world references, scene graph, big lookups. */
const SNAP_SKIP = new Set([
  'circuit',
  'scene',
  'camera',
  'renderer',
  'engine',
  'field',
  'session',
  'weather',
  'sky',
  'lighting',
  'rig',
  'particles',
  'audio',
  'hud',
  'postfx',
  'environment',
  'profile',
  'line',
  'samples',
  'model',
  'group',
  'materials',
  'wheels',
  'entry',
  'team',
  'driver',
  'geometry',
  'material',
  'texture',
  'map',
  'parent',
  'children',
  'vehicle',
  'ai',
  'cars',
  'rivals',
  'target',
  'pose',
  'surfaceProbe',
  'trace',
  // The front end is a DOM tree: slow to walk, and snapshotted during live boot too.
  'frontEnd',
  'ui',
  'container',
  'dom',
  'element',
  'canvas',
  'input',
])

type SnapValue =
  | null
  | undefined
  | number
  | boolean
  | string
  | SnapValue[]
  | { [key: string]: SnapValue }

type SnapTree = { [key: string]: SnapValue }

function isSnapVector(
  v: unknown,
): v is
  | THREE.Vector2
  | THREE.Vector3
  | THREE.Vector4
  | THREE.Quaternion
  | THREE.Euler
  | THREE.Color {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    o.isVector2 === true ||
    o.isVector3 === true ||
    o.isVector4 === true ||
    o.isQuaternion === true ||
    o.isEuler === true ||
    o.isColor === true
  )
}

function isSnapStructure(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    o.isObject3D === true ||
    o.isMaterial === true ||
    o.isTexture === true ||
    o.isBufferGeometry === true ||
    v instanceof Map ||
    v instanceof Set
  )
}

/** Deep-copy the value leaves of `o`; `depth` bounds the walk so a stray
 *  back-reference past SNAP_SKIP cannot run away. */
function snapState(o: unknown, depth = 4): SnapTree | null {
  if (!o || typeof o !== 'object') return null
  const src = o as Record<string, unknown>
  const out: SnapTree = {}
  for (const k of Object.keys(src)) {
    if (SNAP_SKIP.has(k)) continue
    const v = src[k]
    const t = typeof v
    if (
      v === null ||
      v === undefined ||
      t === 'number' ||
      t === 'boolean' ||
      t === 'string'
    ) {
      out[k] = v as SnapValue
      continue
    }
    if (t === 'function' || t === 'symbol') continue
    if (ArrayBuffer.isView(v)) {
      out[k] = (v as unknown as { slice(): SnapValue }).slice()
      continue
    }
    if (Array.isArray(v)) {
      const list = v as unknown[]
      if (list.every((x) => x === null || typeof x !== 'object'))
        out[k] = list.slice() as SnapValue[]
      else if (depth > 0)
        out[k] = list.map((x) => snapState(x, depth - 1)) as SnapValue[]
      continue
    }
    if (isSnapVector(v)) {
      out[k] = v.toArray()
      continue
    }
    if (isSnapStructure(v)) continue
    if (depth > 0) out[k] = snapState(v, depth - 1)
  }
  return out
}

/** Write a snapshot tree back into the live object, in place — never replaces
 *  a reference. */
function restoreState(o: unknown, snap: SnapTree | null, depth = 4): void {
  if (!o || !snap || typeof o !== 'object') return
  const dst = o as Record<string, unknown>
  for (const k of Object.keys(snap)) {
    const s = snap[k]
    const v = dst[k]
    if (s === null || s === undefined || typeof s !== 'object') {
      dst[k] = s
      continue
    }
    if (ArrayBuffer.isView(s)) {
      if (
        ArrayBuffer.isView(v) &&
        (v as unknown as { length: number }).length === s.length
      ) {
        ;(v as unknown as { set(a: ArrayLike<number>): void }).set(
          s as unknown as ArrayLike<number>,
        )
      }
      continue
    }
    // A vector snapshots as an array, so it must be recognised before the
    // array branch or it is silently dropped.
    if (Array.isArray(s) && v && typeof v === 'object' && isSnapVector(v)) {
      ;(v as unknown as { fromArray(a: ArrayLike<number>): void }).fromArray(
        s as number[],
      )
      continue
    }
    if (Array.isArray(s)) {
      if (!Array.isArray(v)) continue
      const list = v as unknown[]
      for (let i = 0; i < s.length && i < list.length; i++) {
        const si = s[i]
        if (si === null || typeof si !== 'object') list[i] = si
        else if (depth > 0)
          restoreState(list[i], si as unknown as SnapTree, depth - 1)
      }
      continue
    }
    if (!v || typeof v !== 'object') continue
    if (depth > 0) restoreState(v, s as unknown as SnapTree, depth - 1)
  }
}

// --- CAR LEVEL OF DETAIL ---
// Tiers are expressed in RENDERED PIXELS subtended by the car, never in metres,
// so the ladder holds at any resolution and focal length. The tyre and the rim
// face are never dropped: the tyre is open at the hub, so hiding the rim would
// leave a hole you can see the world through.
const CAR_LOD_PX = [280, 160, 60]
/** Deadband on the tier boundaries — a car sitting on one must not flicker. */
const CAR_LOD_HYST = 1.15
/** Half the car's diagonal; the sphere the pixel size is measured from. */
const CAR_LOD_RADIUS = 2.6
/** Slack on the off-frustum cull: a hidden car casts no shadow, so the margin
 *  must exceed the furthest a shadow travels from its caster (5.7 m at 10 deg). */
const CAR_LOD_MARGIN = 14

/** Coarsest tier at which each `body:*` bucket still draws. */
const BODY_LOD: Record<string, number> = {
  paint: 3,
  carbonMatte: 3,
  carbon: 3,
  cockpitTrim: 2,
  glass: 1,
  darkMetal: 1,
  exhaust: 1,
  rainLight: 1,
}

/** Coarsest tier at which each `body:*` bucket still CASTS. A shadow is a
 *  silhouette, so only the shells and the tyres carry it. */
const BODY_SHADOW_LOD: Record<string, number> = {
  paint: 3,
  carbonMatte: 3,
  carbon: 3,
  cockpitTrim: 1,
  glass: 0,
  darkMetal: 1,
  exhaust: 0,
  rainLight: 0,
}

/** Metres past which nothing needs to cast. Must clear the CSM's last cascade
 *  box (~424 m reach plus headroom); the ladder is anchored to the CAMERA. */
const SHADOW_CAST_RANGE = 620

interface LODEntry {
  obj: THREE.Object3D
  tier: number
}

interface LODTable {
  parts: LODEntry[]
  marbles: THREE.InstancedMesh[]
  casters: LODEntry[]
  set: WheelSet | null
}

/** `THREE.Object3D` does not declare the `is*` flags, so they are narrowed here. */
function isMesh(o: THREE.Object3D): o is THREE.Mesh {
  return (o as THREE.Mesh).isMesh === true
}

function isInstancedMesh(o: THREE.Object3D): o is THREE.InstancedMesh {
  return (o as THREE.InstancedMesh).isInstancedMesh === true
}

/** Screen-size LOD and off-frustum culling for the cars. Parts are resolved by
 *  IDENTITY or `body:<bucket>` names, never by child order; the marble gate is `wheels.js`'s. */
class CarLOD {
  _tables: WeakMap<CarModel, LODTable>
  _frustum: THREE.Frustum
  _mat: THREE.Matrix4
  _sphere: THREE.Sphere
  /** Debug read-back, published through `stats()`. */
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
    const parts: LODEntry[] = []
    const marbles: THREE.InstancedMesh[] = []
    const casters: LODEntry[] = []
    const add = (
      o: THREE.Object3D | null | undefined,
      tier: number,
      shadowTier = tier,
    ): void => {
      if (!o) return
      parts.push({ obj: o, tier })
      if (o.castShadow)
        casters.push({ obj: o, tier: Math.min(tier, shadowTier) })
    }
    const addCaster = (
      o: THREE.Object3D | null | undefined,
      shadowTier: number,
    ): void => {
      if (o && o.castShadow) casters.push({ obj: o, tier: shadowTier })
    }

    for (const child of model.group.children) {
      const n = child.name || ''
      if (n.startsWith('body:')) {
        const bucket = n.slice(5)
        add(child, BODY_LOD[bucket] ?? 3, BODY_SHADOW_LOD[bucket] ?? 3)
      } else if (n === 'teamDecals') add(child, 0)
      else if (child === model.driver.root && model.detail === 'low') {
        add(model.driver.body, 0)
        add(model.driver.helmet, 2)
      }
    }

    const set = model.wheels
    if (set && set.wheels) {
      for (const w of set.wheels) {
        let seenBand = false
        for (const o of w.spinGroup.children) {
          if (!isMesh(o) && !isInstancedMesh(o)) continue
          if (o === w.marbles) {
            marbles.push(o as THREE.InstancedMesh)
            continue
          }
          if (o.material === w.tyreMat) {
            addCaster(o, 3)
            continue
          } // the tyre always draws
          if (o.material === w.discMat) {
            add(o, 0)
            continue
          }
          if (!seenBand) {
            seenBand = true
            add(o, 1)
            continue
          } // sidewall band
          // rim barrel / cover / nut — the wheel face, never dropped, but past
          // tier 1 it sits inside the tyre's own shadow.
          addCaster(o, 1)
        }
        for (const o of w.steerPivot.children) {
          if (!isMesh(o) || o === w.blurPlane) continue
          add(o, 0) // upright, caliper, duct
        }
      }
      // Suspension linkage: per-link aerofoils (high) or one merged mesh (low).
      for (const o of set.group.children) if (isMesh(o)) add(o, 1, 0)
    }

    const t: LODTable = { parts, marbles, casters, set }
    this._tables.set(model, t)
    return t
  }

  /** @param camera matrices must already be current; @param heightPx viewport
   *  height in CSS pixels; @param enabled `?lod=0` turns the whole thing off. */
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

      const table = this._table(model)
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

      const parts = table.parts
      for (const p of parts) p.obj.visible = tier <= p.tier
      const pickup = table.set ? table.set.pickup > 0.02 : false
      for (const m of table.marbles) m.visible = tier === 0 && pickup

      // SHADOW LOD. A shadow only needs the silhouette, so the casters are
      // graded on a coarser ladder than the parts that are drawn.
      const inRange =
        !enabled ||
        group.position.distanceTo(camera.position) < SHADOW_CAST_RANGE
      const casters = table.casters
      for (const c of casters) c.obj.castShadow = inRange && tier <= c.tier
    }
  }

  /** Put every car back to full detail: `renderer.compile()` walks the scene
   *  with `traverseVisible`, so an LOD'd-out shader never gets compiled. */
  forceFull(cars: readonly OpponentCar[]): void {
    for (const car of cars) {
      const table = this._table(car.model)
      car.model.group.visible = true
      ;(car.model as CarModel & { __lodTier?: number }).__lodTier = 0
      const parts = table.parts
      for (const p of parts) p.obj.visible = true
      const pickup = table.set ? table.set.pickup > 0.02 : false
      for (const m of table.marbles) m.visible = pickup
      const casters = table.casters
      for (const c of casters) c.obj.castShadow = true
    }
  }
}

// --- WORLD CHUNKING ---
// An InstancedMesh has ONE bounding sphere, so instancing a set across the
// whole circuit turns cullable objects into one uncullable one: split, don't merge.

/** Below this a mesh is already cheap enough that another draw call costs more. */
const CHUNK_MIN_TRIS = 12000
/** Aim for roughly this many triangles per chunk: the triangle saving is flat
 *  across a wide range while the draw-call cost is linear in chunk count. */
const CHUNK_TARGET_TRIS = 16000
/** Hard ceiling on chunks per source mesh — chunking must not cost more calls. */
const CHUNK_MAX = 14
/** Metres of bounding-sphere slack: vertex-shader displacement (crowd bob,
 *  grass, tree sway) pops an exact bound at the frustum edge. */
// KNOWN COST: the CSM's last cascade box only fits its frustum slice, so far
// structures lose their self-shadow; the fix is a fifth cascade in lighting.js.
const CHUNK_PAD = 6

/** Names that must survive as single objects because another module looks them
 *  up: `MarshalPosts` (`game/race.js`), `Grandstands` (`audio/engine.js`), `Crowd` and `StartLights` (`environment.js`). */
const CHUNK_PROTECT = /MarshalPosts|Grandstand|Crowd|StartLight|Flag/i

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
}

interface ChunkWorldResult {
  chunks: WorldChunk[]
  replaced: number
  before: number
  after: number
  log: string[]
}

/** Bucket `n` items by XZ centroid into `want` cells. A uniform grid, not a
 *  k-d tree: most cells of a 4.8 km ribbon are empty, so it is O(n). */
function bucketXZ(
  n: number,
  cx: Float32Array,
  cz: Float32Array,
  want: number,
): Uint32Array[] | null {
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
  // Seed from the ribbon's own scale, then coarsen until the bucket count is
  // inside budget.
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

  // A grid over a ribbon leaves a long tail of nearly empty cells, and each
  // still costs a full draw call: fold small cells into their nearest neighbour.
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

  if (isInstancedMesh(mesh)) {
    const n = mesh.count
    if (n < 16 || baseTris * n < CHUNK_MIN_TRIS) return null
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
    const buckets = bucketXZ(n, cx, cz, want)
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

  if (!isMesh(mesh) || baseTris < CHUNK_MIN_TRIS) return null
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
    // three's computeBoundingSphere ignores the index and returns the parent
    // mesh's bounds — the very thing that made this uncullable.
    boundsFromIndex(pos, index, _boxA)
    g.boundingBox = _boxA.clone()
    g.boundingSphere = _boxA.getBoundingSphere(new THREE.Sphere())
    g.boundingSphere.radius += CHUNK_PAD
    out.push(new THREE.Mesh(g, mat))
  }
  return out
}

/** Re-chunk every oversized static mesh under `roots`, in place. Returns the
 *  static world meshes with world-space bounding spheres for the shadow gate. */
function chunkWorld(roots: readonly THREE.Object3D[]): ChunkWorldResult {
  const chunks: WorldChunk[] = []
  const log: string[] = []
  let replaced = 0,
    before = 0,
    after = 0
  for (const root of roots) {
    root.updateMatrixWorld(true)
    const jobs: THREE.Object3D[] = []
    root.traverse((o) => {
      if (!isMesh(o) && !isInstancedMesh(o)) return
      let cur: THREE.Object3D | null = o
      while (cur && cur !== root.parent) {
        if (CHUNK_PROTECT.test(cur.name || '')) return
        cur = cur.parent
      }
      jobs.push(o)
    })
    for (const o of jobs) {
      before++
      const parts = chunkMesh(o as THREE.Mesh | THREE.InstancedMesh)
      if (!parts) {
        after++
        continue
      }
      replaced++
      after += parts.length
      log.push(
        `${o.name || '?'}${isInstancedMesh(o) ? `[${o.count}]` : ''}->${parts.length}`,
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
      ;(
        o as THREE.Object3D & {
          __apexChunked?: (THREE.Mesh | THREE.InstancedMesh)[]
        }
      ).__apexChunked = parts
    }
  }
  // Second walk: cache a WORLD-space bounding sphere so the per-frame caster
  // gate is a distance compare and never touches matrices.
  for (const root of roots) {
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      if (!isMesh(o) && !isInstancedMesh(o)) return
      if (!o.castShadow) return
      // Measure an InstancedMesh through its own `boundingSphere`, not the
      // geometry's: the geometry's is one instance at the local origin.
      let local: THREE.Sphere | null = null
      if (isInstancedMesh(o)) {
        if (!o.boundingSphere) o.computeBoundingSphere()
        local = o.boundingSphere
      } else if (o.geometry) {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere()
        local = o.geometry.boundingSphere
      }
      if (!local) return
      chunks.push({
        mesh: o,
        sphere: _bsA.copy(local).clone().applyMatrix4(o.matrixWorld),
      })
    })
  }
  return { chunks, replaced, before, after, log }
}

// --- THE ENGINE ---

interface EngineOptions {
  maxPixelRatio?: number
  timeOfDay?: number
  detail?: EnvironmentDetail
  weather?: string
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

/** The `window.__FORMULA__` capture contract, as `tools/shot.mjs` expects. */
interface FormulaCaptureAPI {
  ready: boolean
  version: string
  engine: Engine
  /** The three namespace the engine was built against: a dynamic import pulls
   *  in a different module instance, so diagnostic tools get different classes. */
  THREE: typeof THREE
  pause(): void
  resume(): void
  renderFrame(i: number): void
  capture(shot: string, frameIndex?: number): Promise<boolean>
  settle(): Promise<void>
  stats(): EngineStats
}

declare global {
  interface Window {
    __FORMULA__?: FormulaCaptureAPI
  }
}

/** `fx/particles.ts` reads `sampleIndex`/`curvatureAt` off the circuit, which
 *  `physics/vehicle.ts` does not model; the runtime object is the full Circuit. */
function asParticleCar(c: OpponentCar): ParticleCar {
  return c as unknown as ParticleCar
}

/** The session publishes "no value" as `null` and the HUD's frame type spells
 *  it `undefined`; the HUD guards on both, so the bridge lives here. */
function hudRaceFrame(snap: SessionRaceSnapshot): HudRaceSnapshot {
  return snap as unknown as HudRaceSnapshot
}

interface ShotCamera {
  position: THREE.Vector3
  lookAt: THREE.Vector3
  fov: number
}

interface SimSnapshot {
  cars: {
    vehicle: SnapTree | null
    ai: SnapTree | null
    record: SnapTree | null
  }[]
  field: SnapTree | null
  session: SnapTree | null
  weather: SnapTree | null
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
  /** The name of the capture currently being staged, or null in live play. */
  captureShot: string | null
  /** True while a capture drives the player car through the autopilot. */
  captureAutoDrive: boolean
  /** True once `init()` has finished and the capture contract is live. */
  ready: boolean

  stats: EngineStats

  renderer!: THREE.WebGLRenderer
  scene!: THREE.Scene
  camera!: THREE.PerspectiveCamera
  /** The exponential fog the frame updates each render tick. */
  fog: THREE.FogExp2 | null

  sky!: Sky
  lighting!: Lighting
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
  weather!: Weather
  session!: RaceSession

  /** Screen-size car LOD. `?lod=0` disables it for A/B measurement. */
  carLod: CarLOD
  lodEnabled: boolean
  _fpsSamples: number[]
  /** Previous frame's camera position — the motion-blur / TAA cut detector. */
  _prevCamPos: THREE.Vector3
  _camCut: boolean

  /** Static world meshes with a cached world-space shadow sphere. */
  _worldChunks: WorldChunk[]
  _simBaseline: SimSnapshot | null
  /** The attract-mode driver that drives the player car. */
  _autoDriver: AIDriver | null
  /** True while the autopilot owns the player car. */
  _autopilot: boolean
  /** Latched by the first E/Q press; see the MANUAL GEARBOX note in `step()`. */
  _manualGearbox: boolean
  _staticCam: ShotCamera | null
  /** `?weather=` override, pinned for the live game and every capture. */
  _weatherFlag: string | null
  /** `?sunover=el,side,skew[,hour]` override, applied per staged shot. */
  _sunOverride: (number | null)[] | null
  /** `?fogk=` extinction scale. */
  _fogK: number | undefined
  /** `?fogh=` aerosol scale height. */
  _fogH: number | undefined
  /** The installed `window.__FORMULA__` object. */
  _api: FormulaCaptureAPI | null
  /** The resize listener, so `dispose()` can remove it. */
  _onResize: () => void
  /** The rAF handle. */
  _raf: number | null

  constructor(container: HTMLElement, opts: EngineOptions = {}) {
    this.container = container
    this.opts = opts
    this.running = false
    this.frozen = false
    this.accumulator = 0
    this.simTime = 0
    this.frame = 0
    this.lastTime = 0
    this.captureShot = null
    this.captureAutoDrive = false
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
    /** Screen-size car LOD. `?lod=0` disables it for A/B measurement. */
    this.carLod = new CarLOD()
    this.lodEnabled = true
    this._fpsSamples = []
    /** Previous frame's camera position — the motion-blur / TAA cut detector. */
    this._prevCamPos = new THREE.Vector3()
    this._camCut = true

    this.fog = null
    this._worldChunks = []
    this._simBaseline = null
    this._autoDriver = null
    this._autopilot = false
    this._manualGearbox = false
    this._staticCam = null
    this._weatherFlag = null
    this._sunOverride = null
    this._fogK = undefined
    this._fogH = undefined
    this._api = null
    this._raf = null
    this._onResize = () => this.resize()
  }

  // -- setup ---------------------------------------------------------------

  async init(): Promise<this> {
    const width = this.container.clientWidth || window.innerWidth
    const height = this.container.clientHeight || window.innerHeight

    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // SMAA in the post stack does this better
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
      alpha: false,
    })
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, this.opts.maxPixelRatio ?? 2),
    )
    this.renderer.setSize(width, height)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // TONE MAPPING IS OWNED BY PostFX, NOWHERE ELSE. Every pass in the post
    // stack renders into a render target, and three only applies
    // `renderer.toneMapping` / `outputColorSpace` when drawing to the canvas,
    // so ACESFilmic here did nothing for the normal path but silently double
    // tone-mapped anything that ever drew straight to screen. `postfx.js` runs
    // the single ACES fit and the single sRGB encode, on scene-referred linear
    // values, after applying the exposure below exactly once;
    // `toneMappingExposure` survives purely as the shared scalar that
    // `lighting.js` meters into and `postfx.js` reads.
    this.renderer.toneMapping = THREE.NoToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.shadowMap.enabled = true
    // PCFSoftShadowMap is deprecated in three r185 (warns, then falls back to
    // PCFShadowMap). `lighting.js` runs its own cascaded PCSS kernel, so the
    // built-in filter choice is cosmetic; asking for the mode we actually get
    // keeps the console clean.
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.shadowMap.autoUpdate = true
    this.renderer.info.autoReset = false
    this.container.appendChild(this.renderer.domElement)
    assets.attachRenderer(this.renderer)

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.25, 6000)
    this.camera.position.set(0, 3, 10)

    // --- sky + lighting -----------------------------------------------------
    this.sky = new Sky({
      timeOfDay: this.opts.timeOfDay ?? 15.2,
      cloudCoverage: 0.4,
    })
    this.scene.add(this.sky.mesh)
    this.lighting = new Lighting(this.renderer, this.scene, this.sky, {
      shadowRadius: 52,
    })
    this.lighting.setCamera(this.camera) // cascaded shadows are fitted to the view frustum
    this.lighting.refreshEnvironment()

    this.fog = new THREE.FogExp2(0x9fb6cf, 0.00085)
    this.scene.fog = this.fog

    // --- world --------------------------------------------------------------
    this.circuit = new Circuit()
    this.circuit.build()
    this.scene.add(this.circuit.group)

    this.environment = new Environment(this.circuit, {
      detail: this.opts.detail ?? 'high',
    })
    const envGroup = this.environment.build()
    this.scene.add(envGroup)

    // Split the track-wide meshes so the frustum and the shadow cascades can
    // reject them (see WORLD CHUNKING above). Runs before anything caches a
    // scene-graph reference; `?chunk=0` skips it.
    this._worldChunks = []
    if (new URLSearchParams(location.search).get('chunk') !== '0') {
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

    // --- cars ---------------------------------------------------------------
    this.entries = fullGrid()
    this.field = new OpponentField({
      circuit: this.circuit,
      scene: this.scene,
      entries: this.entries,
      playerIndex: 0,
    })
    this.player = this.field.player

    // --- systems ------------------------------------------------------------
    this.input = new Input(window)
    this.rig = new CameraRig(this.camera, { circuit: this.circuit })
    this._target = {
      position: this.player.vehicle.position,
      quaternion: this.player.vehicle.quaternion,
      speed: 0,
      telemetry: this.player.vehicle.telemetry,
      driver: this.player.model.driver.root,
    }
    this.rig.follow(this._target)
    this.rig.setMode('chase')

    this.hud = new HUD(this.container, { circuit: this.circuit })
    this.hud.resize(width, height, Math.min(window.devicePixelRatio || 1, 2))

    this.particles = new Particles(this.scene)
    this.particles.setViewport(height, this.camera.fov)
    this.audio = new EngineAudio()
    this.audio.attachPlayer(this.player.vehicle)

    this.weather = new Weather({
      sky: this.sky,
      lighting: this.lighting,
      circuit: this.circuit,
      scene: this.scene,
      camera: this.camera,
      rig: this.rig,
      particles: this.particles,
      carMaterials: this.field.cars.map((c) => c.model.materials),
      trackMaterial: assets.items.get('mat:track/asphalt') as
        THREE.MeshStandardMaterial | undefined,
    })
    this.weather.setState(this.opts.weather ?? 'dry', { immediate: true })

    // Audio needs the world to spatialise opponents, occlude behind stands and
    // pick the cockpit/TV mix. Everything it reads is read-only.
    this.audio.attachWorld({
      camera: this.camera,
      rig: this.rig,
      field: this.field,
      circuit: this.circuit,
      environment: this.environment,
      weather: this.weather,
    })

    // Grip from the weather system feeds straight into the tyre model.
    for (const c of this.field.cars) {
      const v = c.vehicle
      v.surfaceProbe = () => ({
        grip: this.weather.gripAt(v.trackS, v.trackLateral),
      })
    }

    this.session = new RaceSession({
      circuit: this.circuit,
      // `game/race.ts` models the car's config as an open bag
      // (`[key: string]: unknown`) so race control can read and write the fuel
      // and wear knobs; `physics/vehicle.ts` declares a closed `VehicleConfig`.
      // The runtime object is the same one, so the view is widened here.
      cars: this.field.cars as unknown as RaceCar[],
      totalLaps: this.opts.laps ?? 12,
      playerIndex: 0,
    })
    // DEFAULT BOOT GOES STRAIGHT TO THE LIGHTS. `session.start()` arms a full
    // grand prix including the choreographed formation lap — right when the
    // front end asks for it, but wrong for a bare boot (a capture, `?ui=0`, or
    // anyone who just loads the page): for the ~29 s of the formation lap race
    // control poses every car with `_kinematic()` and the player's steering,
    // throttle and brake are discarded (measured: holding throttle + left
    // produced `controls.throttle 0.22, controls.steer 0`).
    // `RaceFrontEnd` re-arms whatever session the player actually picks.
    this.session.beginSession('race', { lights: true, formation: false })

    // Start the field rolling so the first frames are not a standing start.
    for (const c of this.field.cars) {
      const slot = this.circuit.gridSlot(c.index)
      c.vehicle.reset({ s: slot.s, lateral: slot.lateral, speed: 0 })
    }

    // --- post ----------------------------------------------------------------
    this.postfx = new PostFX(this.renderer, this.scene, this.camera, {
      msaa: 0,
    })
    // FX hook: soft-particle depth fade reads the GTAO G-buffer; heat haze needs
    // the renderer to blit the framebuffer.
    this.particles.attachRenderer(this.renderer, this.camera, this.postfx)
    this._applyDebugFlags()

    this._bindEvents()
    this._installCaptureAPI()

    // First render primes shader compilation before we say ready.
    this.field.syncModels()
    this.rig.snap()
    this.rig.update(FIXED_DT)
    await this.settle()

    // The world is pristine exactly here: built, staged, and not yet stepped by
    // a single wall-clock frame. Bank it, so `capture()` can always come back.
    this._simBaseline = this._snapshotSim()

    this.ready = true
    if (this._api) this._api.ready = true
    return this
  }

  /** Bank every piece of mutable simulation state a restage cannot reach.
   *  See the DETERMINISTIC CAPTURE block above for why this exists. */
  _snapshotSim(): SimSnapshot {
    const cars = this.field.cars.map((c) => ({
      vehicle: snapState(c.vehicle),
      ai: c.ai ? snapState(c.ai) : null,
      record: snapState({
        distance: c.distance,
        lastS: c.lastS,
        lap: c.lap,
        position: c.position,
        inPit: c.inPit,
        compound: c.compound,
      }),
    }))
    return {
      cars,
      field: snapState({
        time: this.field.time,
        drsEnabled: this.field.drsEnabled,
      }),
      // Race control owns fuel load and tyre wear and writes both into
      // `vehicle.cfg` — a capture starting on lap 4's fuel is a different car.
      // Snapshotting it is cheap (scalars plus two ring buffers).
      session: snapState(this.session, 3),
      weather: snapState(this.weather, 2),
    }
  }

  /** Put the sim back to the state banked at the end of `init()` and re-seed
   *  every PRNG stream the drivers own, so a capture is a pure function of its
   *  shot name again. */
  _restoreSim(): void {
    const snap = this._simBaseline
    if (!snap) return
    this.field.cars.forEach((c, i) => {
      const s = snap.cars[i]
      if (!s) return
      restoreState(c.vehicle, s.vehicle)
      if (c.ai && s.ai) restoreState(c.ai, s.ai)
      restoreState(c, s.record)
      // `AIDriver.rng` is a closure over a counter, so it cannot be
      // snapshotted — it has to be replaced. The stream only has to be the SAME
      // every time, not the one `opponents.js` built; the persona was drawn
      // from it at construction and is already restored above.
      if (c.ai) c.ai.rng = makeRng(hashSeed(`capture:ai:${c.index}`))
    })
    restoreState(this.field, snap.field)
    restoreState(this.session, snap.session, 3)
    restoreState(this.weather, snap.weather, 2)
    // Cheapest fix for the engine's own driver: throw it away. It is rebuilt
    // next step from a fixed seed — by construction the same stream.
    this._autoDriver = null
    this._autopilot = true
    /** Latched by the first E/Q press; see the MANUAL GEARBOX note in `step()`. */
    this._manualGearbox = false
  }

  /** Query-string overrides for isolating a subsystem while debugging; every
   *  flag is documented at its branch below. `?fx=0` bypasses the whole post
   *  stack, `?ao=0&bloom=0&look=0&smaa=0&dof=0` switches one pass each. */
  _applyDebugFlags(): void {
    const q = new URLSearchParams(location.search)
    if (!q.toString()) return
    const num = (k: string, d: number): number =>
      q.has(k) ? parseFloat(q.get(k) as string) : d
    if (q.get('fx') === '0') {
      for (const name of ['ao', 'dof', 'bloom', 'smaa', 'look', 'preGrade'])
        this.postfx.enable(name, false)
    }
    for (const name of ['ao', 'dof', 'bloom', 'smaa', 'look', 'preGrade']) {
      if (q.has(name)) this.postfx.enable(name, q.get(name) !== '0')
    }
    // `?env=<float>` — documented as "IBL intensity", but a no-op for any
    // capture: `weather.update()` calls `lighting.setEnvironmentScale(envScale)`,
    // which recomputes the live value from `baseEnvironmentIntensity` every
    // frame and threw the override away before the first rendered frame. Set
    // the BASE so the flag survives, and keep the live write so a frozen shot
    // updates at once.
    if (q.has('env')) {
      this.lighting.baseEnvironmentIntensity = num('env', 1)
      this.lighting.setEnvironmentIntensity(num('env', 1))
    }
    if (q.has('exposure'))
      this.renderer.toneMappingExposure = num('exposure', 0.95)
    if (q.has('fog') && q.get('fog') === '0') {
      this.fog = null
      this.scene.fog = null
    }
    // `?fogk=1.8` — scale the atmospheric extinction without an edit/rebuild
    // cycle. The A/B switch the aerial-perspective curve was measured with; 1
    // is the shipping look.
    if (q.has('fogk')) this._fogK = num('fogk', 1)
    // `?fogh=420` — sweep the aerosol scale height
    // (`lighting.aerialHeightScale`). Diagnostic only: the shipping value is
    // lighting's.
    if (q.has('fogh')) this._fogH = num('fogh', 0)
    // `?lod=0` — every car at full detail, no off-frustum culling. The A/B
    // switch the draw-call numbers in the CarLOD header were measured with.
    if (q.get('lod') === '0') this.lodEnabled = false
    // `?weather=heavyRain` — pins the weather state for the live game AND for
    // every capture shot (see `capture()`), so the wet look can be reviewed.
    if (q.has('weather')) {
      this._weatherFlag = q.get('weather')
      this.weather.setState(this._weatherFlag ?? 'dry', { immediate: true })
    }
    // `?sunover=el,side,skew[,hour]` — override the key-light bearing a capture
    // shot authors through `stageSun`. `-` keeps the authored field.
    if (q.has('sunover')) {
      const f = (q.get('sunover') as string).split(',')
      this._sunOverride = [0, 1, 2, 3].map((i) =>
        f[i] === undefined || f[i] === '-' ? null : parseFloat(f[i]),
      )
    }
  }

  _bindEvents(): void {
    this._onResize = () => this.resize()
    window.addEventListener('resize', this._onResize)

    this.input.on('camera', () => {
      this.rig.cycleMode()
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
      // A reset is a fresh start: hand the gearbox back to the auto box so the
      // driver is never dumped on track holding a gear they forgot they picked.
      this._manualGearbox = false
    })
    const kick = () => this.audio.resume()
    window.addEventListener('pointerdown', kick, { once: true })
    window.addEventListener('keydown', kick, { once: true })
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth
    const h = this.container.clientHeight || window.innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
    this.postfx.setSize(w, h)
    this.particles.setViewport(h, this.camera.fov)
    this.hud.resize(w, h, Math.min(window.devicePixelRatio || 1, 2))
  }

  // -- simulation ----------------------------------------------------------

  /** One fixed physics/AI/session step. */
  step(dt: number): void {
    const t0 = performance.now()

    this.input.update(dt)
    const player = this.player.vehicle

    if (!this.captureShot || this.captureAutoDrive) {
      // The player car is driven by the AI unless a human is providing input.
      const s = this.input.state
      const humanActive =
        Math.abs(s.steer) > 0.02 || s.throttle > 0.02 || s.brake > 0.02

      // MANUAL GEARBOX — E / Q. `vehicle.js` fully implements a sequential
      // shift (the `else` branch of its `controls.autoGearbox` test,
      // `_shift(+1)` / `_shift(-1)` behind `_shiftLock`), but this block
      // hard-coded `autoGearbox: true` and never forwarded
      // `input.actions.shiftUp/shiftDown`, so the two keys reached nothing.
      //
      // Forwarding the flag alone is not enough: the auto box re-evaluates every
      // step, so a downshift granted for one frame is undone by the upshift rule
      // on the next — the driver has to be able to HOLD a gear. So the first
      // deliberate shift latches the box into manual for the rest of the stint;
      // `X` (reset) and handing the car back to the autopilot both restore auto.
      // Captures drive through the autopilot with no key input, so
      // `_manualGearbox` never latches and `autoGearbox` stays true.
      const shiftUp = this.input.actions.shiftUp
      const shiftDown = this.input.actions.shiftDown
      if (shiftUp || shiftDown) this._manualGearbox = true

      if (humanActive || ((shiftUp || shiftDown) && !this._autopilot)) {
        player.setControls({
          steer: s.steer,
          throttle: s.throttle,
          brake: s.brake,
          // The clutch pedal was collected by `input.js` and dropped here, so
          // `vehicle.controls.clutch` was permanently undefined.
          clutch: s.clutch ?? 0,
          drs: s.drs,
          ers: s.ers,
          autoGearbox: !this._manualGearbox,
          shiftUp,
          shiftDown,
        })
        player.drsActive = s.drs && !!this.circuit.drsZoneAt(player.trackS)
        player.drsAvailable = !!this.circuit.drsZoneAt(player.trackS)
        this._autopilot = false
      } else if (!this._autopilot) {
        this._autopilot = true
        this._manualGearbox = false
      }
      if (this._autopilot) this._driveAutopilot(dt)
    }

    this.input.endFrame()

    // DIRTY AIR / SLIPSTREAM. `vehicle.js` exports `applyWakes`, the aero model
    // reads `wake.dirty` and `wake.tow` (see `_aero`), and
    // `telemetry.dirtyAir` / `.slipstream` publish them. `opponents.js` had its
    // OWN copy, so the opponents were unaffected — but the PLAYER, who is not
    // driven by an AIDriver, got no tow and no dirty air.
    //
    // Wire the shared model here, once, for the whole field — BEFORE the
    // vehicles integrate, so this frame's aero sees this frame's gaps — and let
    // `opponents.js` keep its scan for TACTICS only (see the note there). One
    // owner for the physics, one for the decisions.
    applyWakes(this.field.cars, this.circuit)

    this.field.update(dt)
    this.session.update(dt)
    this.weather.update(dt, this.field.cars, player.position)

    for (const c of this.field.cars)
      this.particles.driveFromCar(asParticleCar(c), dt, this.weather.wetness)
    this.particles.update(dt)

    this.simTime += dt
    this.stats.simMs = performance.now() - t0
  }

  /** Attract-mode driver for the player car. The same AI the opponents use, so
   *  the game always shows a convincing lap with no input — and so the capture
   *  shots are reproducible. */
  _driveAutopilot(dt: number): void {
    if (!this._autoDriver) {
      this._autoDriver = new AIDriver({
        vehicle: this.player.vehicle,
        circuit: this.circuit,
        profile: this.field.profile,
        skill: 0.985,
        seed: 999,
        name: 'PLAYER',
      })
    }
    this._autoDriver.update(
      dt,
      this.field.cars.map((c) => c.vehicle),
    )
  }

  /** Per-render-frame visual updates (interpolation-friendly, no physics). */
  updateVisuals(dt: number): void {
    const player = this.player.vehicle

    this.field.syncModels()
    this.sky.update(dt)
    this.environment.update(dt)

    // ORDER IS LOAD BEARING. `rig.update()` writes camera position, orientation
    // and FOV, and `lighting.update()` fits its shadow cascades to the camera
    // FRUSTUM. Metering the cascades before the camera has moved fits them to
    // last frame's view — ~1.5 m behind the car at racing pace. Camera first.
    this._target.speed = player.speed
    this.rig.update(dt)
    // A staged static shot owns the camera outright. It has to be applied HERE,
    // before anything reads the camera back: the shadow cascades, the sun-flare
    // projection, the DOF focus and the motion-blur vanishing point are all
    // camera-derived, so fitting them to the pose `_applyShotCamera` is about
    // to overwrite lit `grid`, `wheel` and `front` with the previous shot.
    if (this._staticCam) this._applyShotCamera()

    // LONG LENS => SHALLOW DEPTH OF FIELD, and for `tv` that is not a garnish.
    // A world-feed corner camera is a 60-100x box lens wide open, so the catch
    // fence in front and the skyline behind are both outside the depth of
    // field — the reason a broadcast frame reads *through* a debris fence.
    if (!this.captureShot) {
      const longLens = this.rig.mode === 'tv'
      const dof = this.postfx.settings.dof
      if (dof.enabled !== longLens) {
        dof.enabled = longLens
        dof.aperture = 0.0009
        dof.maxblur = 0.007
      }
    }
    // `rig.focusDistance` is the live subject distance (documented read-back).
    // A rig-driven DOF shot must track it or the subject drifts out of focus;
    // `postfx.render` re-derives the CoC from `settings.dof.focus` every frame.
    if (
      this.postfx.settings.dof.enabled &&
      !this._staticCam &&
      this.rig.focusDistance > 0.1
    ) {
      this.postfx.settings.dof.focus = this.rig.focusDistance
    }

    // Point sprites are sized in metres, so they must track the live FOV.
    this.particles.setViewport(
      this.renderer.domElement.height / this.renderer.getPixelRatio(),
      this.camera.fov,
    )
    // `project()` below and the shadow cascade fit both read matrixWorldInverse.
    // three only refreshes that during render, so without this the sun flare and
    // the cascades are a frame behind the camera they belong to.
    this.camera.updateMatrixWorld(true)

    // CAR LOD — the largest single item in the frame budget (see CarLOD above).
    // It has to run AFTER the camera is final (the tier is a pixel size, and
    // `_applyShotCamera` may have just replaced the rig pose) and BEFORE the
    // shadow cascades are fitted.
    this.carLod.update(
      this.field.cars,
      this.camera,
      this.renderer.domElement.height / this.renderer.getPixelRatio(),
      this.lodEnabled,
    )

    // Same idea as the car shadow gate, for the static world: a chunk further
    // from the camera than the cascade ladder reaches cannot land in any
    // cascade, so it should not be walked by the shadow pass at all.
    this._gateWorldShadows()

    this.lighting.update(dt, player.position)

    // --- camera motion --------------------------------------------------------
    // A hard cut (tv tower change, restage, rig.snap) teleports the camera.
    // The TAA history and the motion-blur velocity buffer describe the OLD
    // view, so carrying them across ghosts one frame into the new one. Detect
    // the teleport from the camera's own displacement.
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

    // Fog + sun-flare follow the sky.
    //
    // AERIAL PERSPECTIVE IS AN EXTINCTION COEFFICIENT, SO READ IT AS VISIBILITY.
    // `sky.js` replaced three's fog chunk with a single-scattering integral:
    // the haze fraction at range d is 1 - exp(-d * density *
    // lighting.aerialStrength), i.e. Koschmieder with a meteorological
    // visibility of 3.912 / (density * strength).
    //
    // The old 0.00030 + 0.00035*(1-sunUp) gave 0.00044 in the afternoon; with
    // `lighting.aerialStrength` 0.9 that is 11 km of visibility. MEASURED on
    // `chase` with tools/_e5depth.mjs (raycasts the live scene): hoardings
    // 50-250 m 2-9% haze, near canopy 253 m 9.6%, far hillside 652 m 23%, city
    // skyline 4226 m 82%. Nothing between the barrier and half a kilometre
    // picked up any air, so the depth ordering inverted — the 3 km treeline sat
    // at full saturation while the 8 km skyline was correctly hazed. The
    // shipping curve targets ~4.6 km of visibility, doubling the mid-field
    // term: the 650 m hillside goes to 40%, the near hoardings stay under 20%.
    // Weighted toward the constant, not the elevation term — `(1 - sunUp)` is
    // right in kind, but doubling it as well would put dusk under 3 km.
    //
    // Extinction is exponential in range, so a coefficient chosen to make the
    // 650 m hillside read costs the 1-4 km bands their whole dynamic range:
    //
    //   density   vis     650 m    4.2 km
    //   0.00044   9.9 km   23 %     81 %
    //   0.00115   3.8 km   49 %     99 %   <- flattened
    //   0.00072   6.0 km   34 %     94 %   <- shipped
    //
    // MEASURED with `?fogk=` on `wide` against shots/r4-final-wide.png
    // (tools/compare.mjs --grid 6, counting cells with edge energy down more
    // than 15 %): fogk 1.00 (0.00115) lost 4 cells — the far woodland bands
    // and the city skyline compressed into the haze colour and stopped
    // carrying edges at all; fogk 0.63 (0.00072) lost none, and the far field
    // gained edge (+0.39). 0.63 keeps HALF the mid-field gain (hillside
    // 23 % -> 34 %) and gives the far bands their contrast back; above ~0.7 one
    // defect trades for another.
    const sunUp = clamp(this.sky.sunDirection.y, 0, 1)
    if (this.fog) {
      this.fog.color.copy(this.sky.skyColour()).multiplyScalar(1.15)
      this.fog.density =
        (0.00038 + (1 - sunUp) * 0.00029) * (this._fogK ?? 1) +
        this.weather.rain * 0.002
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
        ? clamp(facing, 0, 1) * clamp(sunUp * 3, 0, 1)
        : 0,
    )

    // MOTION BLUR FOLLOWS THE CAMERA, NOT THE CAR. The radial term in
    // `postfx`'s motion pass smears the WHOLE frame away from a vanishing
    // point; it sells the speed of a camera that is itself travelling. Driving
    // it off `player.speed` gave a static trackside tower or an elevated
    // establishing shot full-strength smear while the camera sat still — `tv`
    // and `wide` came out looking like a photograph of a photograph. The cars'
    // own streaks come from the velocity buffer.
    //
    // So: measure the camera's forward ground speed — chase and cockpit get the
    // full effect (the camera really is doing 300 km/h), tv/hero/wide get
    // essentially none, and the vanishing point goes where the camera is going
    // instead of assuming the middle of the frame.
    const along = Math.max(0, _camVel.dot(fwd))
    // SHUTTER ANGLE BELONGS TO THE LENS, NOT TO THE CAR. The velocity buffer
    // still blurs whatever moves across the frame, and a long lens panning with
    // a car at 100 m/s moves the ENTIRE background across the frame — so at a
    // 0.42 shutter and a 14 px ceiling the `tv` and `wide` frames came out
    // uniformly smeared, barriers, fence, skyline and cars alike. A real
    // world-feed camera runs about 1/500 s: the pan is crisp and only the
    // wheels and the sparks streak. Onboard footage is the opposite — a long
    // shutter is most of what sells the speed.
    const onboard = ONBOARD_MODES.has(this.rig.mode)
    // SHUTTER CALIBRATION. 0.42 / 13 px put a ~49 px near-field ceiling on a
    // 900-line frame and the onboard shots came back as mush: barriers,
    // grandstands and skyline unreadable, and the plank sparks — which already
    // bake a 54 px camera-relative streak into the SPRITE — came out as 200 px
    // ribbons because the two smears compose. A real onboard camera runs about
    // 1/100 s at 60 fps, but a game frame is a single sample and reads softer
    // than film at the same angle: 0.30 / 8 px (a ~30 px ceiling at 900, 36 at
    // 1080) keeps the tarmac under the front wing dissolving and hands the far
    // field back.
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

    // HUD.
    if (this.hud.visible) {
      this.hud.render({
        telemetry: player.telemetry,
        race: hudRaceFrame(this.session.snapshot(0)),
        cars: this.session.carDots(),
        playerIndex: 0,
        banner: null,
        flag: this.session.flag,
      })
    }

    this.audio.update(dt)
  }

  /** Turn `castShadow` off for static world chunks outside the cascade ladder's
   *  reach. Pure distance compare against a world-space sphere cached at boot —
   *  ~300 iterations, no allocation, no matrix work. */
  _gateWorldShadows(): void {
    const chunks = this._worldChunks
    if (!chunks || !chunks.length) return
    const p = this.camera.position
    let gated = 0
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]
      const on =
        c.sphere.center.distanceTo(p) - c.sphere.radius < SHADOW_CAST_RANGE
      if (c.mesh.castShadow !== on) c.mesh.castShadow = on
      if (!on) gated++
    }
    this.stats.castersGated = gated
  }

  render(dt: number): void {
    const t0 = performance.now()
    this.renderer.info.reset()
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

  // -- main loop -----------------------------------------------------------

  start(): void {
    if (this.running) return
    this.running = true
    this.lastTime = performance.now()
    const loop = (now: number): void => {
      if (!this.running) return
      this._raf = requestAnimationFrame(loop)
      // rAF hands us a `now` on the frame clock, but `lastTime` was seeded from
      // performance.now() at start(); after a resume the two can disagree by a
      // whole frame and produce a NEGATIVE dt, which averages out to a
      // negative `stats.fps`. Clamp to a sane frame window.
      let dt = (now - this.lastTime) / 1000
      this.lastTime = now
      if (!(dt > 0)) dt = FIXED_DT
      if (dt > 0.25) dt = 0.25

      this._fpsSamples.push(dt)
      if (this._fpsSamples.length > 60) this._fpsSamples.shift()
      this.stats.fps =
        1 /
        (this._fpsSamples.reduce((a, b) => a + b, 0) / this._fpsSamples.length)

      this.accumulator += dt
      let steps = 0
      while (this.accumulator >= FIXED_DT && steps < 5) {
        if (!this.frozen) this.step(FIXED_DT)
        this.accumulator -= FIXED_DT
        steps++
      }
      this.updateVisuals(dt)
      this.render(dt)
      this.frame++
    }
    this._raf = requestAnimationFrame(loop)
  }

  pause(): void {
    this.running = false
    if (this._raf) cancelAnimationFrame(this._raf)
    this._raf = null
  }

  /** Stop the simulation loop — an alias for `pause()`. The engine has exactly
   *  one running state: both names mean "the rAF loop is dead". */
  stop(): void {
    this.pause()
  }

  /** The measured frame rate of the live loop, in frames per second. */
  get fps(): number {
    return this.stats.fps
  }

  // -- capture contract ----------------------------------------------------

  _installCaptureAPI(): void {
    const api: FormulaCaptureAPI = {
      ready: false,
      version: 'formula-gp-1',
      engine: this,
      // The three namespace the engine itself was built against — see
      // `FormulaCaptureAPI.THREE`.
      THREE,
      pause: () => this.pause(),
      resume: () => this.start(),
      renderFrame: (i) => this.renderFrame(i),
      capture: (shot, i) => this.capture(shot, i),
      settle: () => this.settle(),
      stats: () => this.stats,
    }
    this._api = api
    window.__FORMULA__ = api
  }

  /** Advance the sim by exactly one fixed step and render one frame. */
  renderFrame(i: number): void {
    if (!this.frozen) this.step(FIXED_DT)
    // `updateVisuals` applies `_staticCam` itself (see the note there), so the
    // whole camera-derived chain agrees with the camera we are about to render.
    this.updateVisuals(FIXED_DT)
    this.render(FIXED_DT)
    this.frame++
    void i
  }

  /** Await pending PMREM work and force shader compilation. */
  async settle(): Promise<void> {
    this.lighting.refreshEnvironment()
    // Full detail while compiling: `compile()` uses `traverseVisible`.
    this.carLod.forceFull(this.field.cars)
    try {
      await this.renderer.compileAsync(this.scene, this.camera)
    } catch {
      this.renderer.compile(this.scene, this.camera)
    }
    // Two throwaway frames flush the post stack's own programs.
    this.postfx.render(FIXED_DT)
    this.postfx.render(FIXED_DT)
    await new Promise((r) => setTimeout(r, 0))
  }

  /** Deterministically pose the world for a named shot. Every shot resets the
   *  RNG-independent state it needs, so repeated captures of the same name
   *  produce identical frames. */
  async capture(shot: string, frameIndex = 0): Promise<boolean> {
    this.pause()
    // A capture must never include the boot overlay (its fade needs wall time).
    document.getElementById('formula-loading')?.remove()
    this.captureShot = shot
    this.captureAutoDrive = true
    this.frozen = false
    this.frame = 0
    this.simTime = 0
    this._staticCam = null
    // A capture restages the field and teleports the camera: drop the temporal
    // history and live particles, or the first frames carry the last shot's tail.
    this._camCut = true
    this.postfx.resetHistory()
    this.particles.reset()
    // Rewind the whole simulation before staging anything (see DETERMINISTIC
    // CAPTURE): without this, capture N+1 inherits capture N's tyre
    // temperatures, fuel load, wear and every driver's PRNG stream.
    this._restoreSim()

    const c = this.circuit
    const P = this.player.vehicle

    /** Speed the AI would actually be doing here — keeps the field stable. */
    const paceAt = (s: number): number =>
      this.field.profile[c.sampleIndex(s)] * 0.97

    /** Stage the whole field around the player: a few cars ahead (so the frame
     *  has depth) and the rest strung out behind, all at racing pace. */
    const put = (s: number, lateral: number, speed?: number): void => {
      const AHEAD = [17, 33, 54]
      // KEEP THE FIELD ON THE ROAD — see `laneOffset` in track/circuit.ts.
      this.field.cars.forEach((car, i) => {
        let off
        if (i === 0) off = 0
        else if (i <= AHEAD.length) off = AHEAD[i - 1]
        // ~19 m at racing pace is ~0.22 s — a close but readable timing tower.
        else off = -(14 + (i - AHEAD.length) * 19)
        const at = c.wrapS(s + off)
        const lat = i === 0 ? lateral : laneOffset(c, at, i % 2 ? 1 : -1)
        car.vehicle.reset({
          s: at,
          lateral: lat,
          speed: i === 0 ? (speed ?? paceAt(at)) : paceAt(at),
        })
      })
      void P
    }

    /** Stage a moving shot upstream of `s` so that after the harness's ~90
     *  warm frames (1.5 s) the car is actually AT the point we chose. */
    const lead = (s: number): number => c.wrapS(s - paceAt(s) * 1.45)

    /** A photogenic medium-fast corner: big enough radius to be taken at speed. */
    const findCorner = (): number => {
      let best = 0,
        bestSpeed = 0
      for (let i = 0; i < c.samples.length; i += 2) {
        const k = Math.abs(c.samples[i].curvature)
        if (k < 1 / 240 || k > 1 / 95) continue
        const v = this.field.profile[i]
        if (v > bestSpeed) {
          bestSpeed = v
          best = i
        }
      }
      return best * c.step
    }

    /**
     * PUT THE SUN WHERE THE SHOT NEEDS IT. A clock time alone does not decide
     * whether a frame has shadows in it; the BEARING of the sun relative to the
     * lens does. `grid` once photographed with literally no shadow on the
     * tarmac, and it was not the cascade ladder: at 10:24 the sun sat 173 deg
     * round from the camera — dead behind it — so every car's shadow fell along
     * the track and hid underneath its own caster (measured with
     * tools/_sunprobe.mjs).
     *
     * So author the bearing off the TRACK, not off the clock. `side` is which of
     * the driver's hands the sun stands over at `s` (+1 = right), which makes
     * shadows rake ACROSS the frame for any camera looking along the road.
     * Elevation still comes from the clock so the sky colour and the metered
     * exposure stay honest — only the compass bearing is a directorial choice.
     *
     * `skewDeg` rotates that bearing off the perpendicular. Dead square to the
     * road is right for a head-on shot but WRONG for a broadside one: a car seen
     * from the side with the sun square across the track throws its shadow along
     * its own 5.5 m length, underneath itself, and `tv` photographed with no
     * shadow for exactly that reason. Skewing puts the shadow diagonally out
     * from under the car where the lens can see it.
     */
    const stageSun = (
      hour: number,
      atS: number,
      side = 1,
      elevationDeg: number | null = null,
      skewDeg = 0,
    ): void => {
      // `?sunover=el,side,skew[,hour]` — sweep a shot's key light without an
      // edit/rebuild cycle. Any field may be `-` to keep the authored value.
      const ov = this._sunOverride
      if (ov) {
        if (ov[0] !== null) elevationDeg = ov[0]
        if (ov[1] !== null) side = ov[1]
        if (ov[2] !== null) skewDeg = ov[2]
        if (ov[3] !== null) hour = ov[3]
      }
      this.sky.setTimeOfDay(hour)
      const sm = c.sampleAt(atS)
      const k = THREE.MathUtils.degToRad(skewDeg) * side
      // Rotate `right` about +Y by the skew, staying in the ground plane.
      const x = sm.right.x * Math.cos(k) + sm.right.z * Math.sin(k)
      const z = -sm.right.x * Math.sin(k) + sm.right.z * Math.cos(k)
      const az = (Math.atan2(x * side, z * side) * 180) / Math.PI
      this.sky.setSun(elevationDeg ?? this.sky.elevation, az)
    }

    // Default look: mid-afternoon, dry, HUD off.
    this.sky.setTimeOfDay(15.2)
    this.weather.setState(this._weatherFlag ?? 'dry', { immediate: true })
    this.hud.setVisible(false)
    this.postfx.settings.dof.enabled = false
    this.postfx.settings.bloom.strength = 0.42
    this.postfx.settings.vignette = 0.32
    this.postfx.settings.flare = 0.32
    this.rig.orbitSpeed = 0

    // A corner with elevation and a good background, plus a long straight.
    const CORNER_S = c.wrapS(findCorner())
    const STRAIGHT_S = c.wrapS((c.drsZones[0]?.startS ?? 0) + 180)
    const HERO_S = c.wrapS(findCorner() + 260)

    switch (shot) {
      case 'cockpit':
        put(lead(CORNER_S), c.racingLineOffset(lead(CORNER_S)))
        this.rig.setMode('cockpit')
        break

      case 'tv':
        put(
          lead(c.wrapS(CORNER_S - 20)),
          c.racingLineOffset(lead(c.wrapS(CORNER_S - 20))),
        )
        // The clock's own bearing put the sun 22 deg off the lens axis: a world
        // feed straight into the sun, with everything showing the camera its
        // shaded side. A tower camera is broadside to the car, so the sun goes
        // three-quarter across the road (55 deg off square): the flank the lens
        // sees is lit, and the shadow rakes diagonally out from under the floor.
        stageSun(16.5, CORNER_S, +1, null, 55)
        this.rig.setMode('tv')
        // See the note in `updateVisuals`: a world feed is a long lens wide
        // open, and the shallow depth of field turns the foreground catch fence
        // from a hard black lattice into the grey veil a photograph shows.
        this.postfx.settings.dof.enabled = true
        this.postfx.settings.dof.aperture = 0.0009
        this.postfx.settings.dof.maxblur = 0.007
        break

      case 'beauty': {
        // Golden hour, keyed from the car's right — the side the hero rig orbits
        // to — so the flank the lens sees is the lit one and the shadow rakes
        // left of frame. At the clock's own 11 deg the car sat in the main
        // grandstand's shadow (a 15 m stand throws 75 m at that elevation) and
        // the frame had no contact shadow at all; 17 deg still reads as low sun.
        stageSun(17.6, HERO_S, +1, 17)
        put(HERO_S, 0, 0)
        this.frozen = true
        this.rig.setMode('hero')
        this.rig.orbitAngle = 0.72 // three-quarter front, from the car's right
        this.postfx.settings.dof.enabled = true
        this.postfx.settings.dof.focus = 8.8
        this.postfx.settings.dof.aperture = 0.0011
        this.postfx.settings.dof.maxblur = 0.008
        this.postfx.settings.bloom.strength = 0.55
        this.postfx.settings.flare = 0.5
        break
      }

      case 'wide':
        put(lead(CORNER_S), c.racingLineOffset(lead(CORNER_S)))
        // An elevated establishing shot looks DOWN on the cars, so the only
        // shadow it can see reaches out from under the floor. At the clock's
        // 36 deg a car throws 1.2 m — entirely inside its own 2 m width from
        // above — and the field read as decals on the tarmac. 26 deg doubles
        // that, and skewing 30 deg off square walks it past the front wing.
        stageSun(15.2, CORNER_S, -1, 26, 30)
        this.rig.setMode('wide')
        break

      case 'grid': {
        // Mid-morning, but raked ACROSS the grid rather than down it: at the
        // clock's own bearing every one of the twenty shadows fell along the
        // road and vanished under its own car. 38 deg is the trade — high
        // enough that the pit building and the main grandstand do not throw the
        // grid into shade, low enough that a car's shadow is 1.2x its own
        // height and reads as a contact shadow from 100 m.
        stageSun(10.4, c.gridSlot(0).s, +1, 38)
        this.field.cars.forEach((car, i) => {
          const slot = c.gridSlot(i)
          car.vehicle.reset({ s: slot.s, lateral: slot.lateral, speed: 0 })
        })
        this.frozen = true
        const g0 = c.gridSlot(0)
        // Behind the last row, elevated: the classic pre-start establishing shot.
        const eye = c.pointAt(c.wrapS(g0.s - 108), 0, 0)
        eye.y += 9.5
        const look = c.pointAt(c.wrapS(g0.s + 6), 0, 0)
        look.y += 1.0
        this._staticCam = { position: eye, lookAt: look, fov: 34 }
        break
      }

      case 'wheel': {
        put(HERO_S, 0, 0)
        this.frozen = true
        const car = this.player.model
        const hub = new THREE.Vector3(0.81, 0.36, -1.62)
          .applyQuaternion(P.quaternion)
          .add(P.position)
        const eye = hub
          .clone()
          .add(
            new THREE.Vector3(1.55, 0.42, -1.15).applyQuaternion(P.quaternion),
          )
        this._staticCam = { position: eye, lookAt: hub, fov: 34 }
        this.postfx.settings.dof.enabled = true
        this.postfx.settings.dof.focus = eye.distanceTo(hub)
        this.postfx.settings.dof.aperture = 0.0038
        this.postfx.settings.dof.maxblur = 0.01
        void car
        break
      }

      case 'front': {
        this.sky.setTimeOfDay(16.8)
        put(HERO_S, 0, 0)
        this.frozen = true
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(P.quaternion)
        // Ahead of the nose, looking back down the centreline.
        const eye = P.position.clone().addScaledVector(fwd, 9.2)
        eye.y += 0.58
        const look = P.position.clone().addScaledVector(fwd, -0.4)
        look.y += 0.4
        this._staticCam = { position: eye, lookAt: look, fov: 30 }
        this.postfx.settings.dof.enabled = true
        this.postfx.settings.dof.focus = 9.2
        this.postfx.settings.dof.aperture = 0.0022
        break
      }

      case 'hud':
        put(lead(STRAIGHT_S), c.racingLineOffset(lead(STRAIGHT_S)))
        this.rig.setMode('chase')
        this.hud.setVisible(true)
        break

      case 'chase':
      default:
        put(lead(CORNER_S), c.racingLineOffset(lead(CORNER_S)))
        this.rig.setMode('chase')
        break
    }

    this.postfx.applySettings()
    this.lighting.syncToSky()
    this.lighting.refreshEnvironment()

    this.field.syncModels()
    this._target.speed = P.speed
    this._applyShotCamera(frameIndex)
    this.rig.snap()
    this.rig.update(FIXED_DT)
    // The rig knows its own subject distance; a rig-driven DOF shot should focus
    // there rather than on a hard-coded number that drifts when the camera moves.
    if (
      !this._staticCam &&
      this.postfx.settings.dof.enabled &&
      this.rig.focusDistance > 0.1
    ) {
      this.postfx.settings.dof.focus = this.rig.focusDistance
      this.postfx.applySettings()
    }
    this.field.syncModels()
    await this.settle()
    return true
  }

  _applyShotCamera(_frameIndex = 0): void {
    if (!this._staticCam) return
    const { position, lookAt, fov } = this._staticCam
    this.camera.position.copy(position)
    this.camera.up.set(0, 1, 0)
    this.camera.lookAt(lookAt)
    if (this.camera.fov !== fov) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
    this.rig.position.copy(position)
    this.rig.lookAt.copy(lookAt)
  }

  dispose(): void {
    this.pause()
    window.removeEventListener('resize', this._onResize)
    this.input.dispose()
    this.hud.dispose()
    this.particles.dispose()
    this.audio.dispose()
    this.weather.dispose()
    this.field.dispose()
    this.postfx.dispose()
    this.lighting.dispose()
    assets.dispose()
    this.renderer.dispose()
  }
}
