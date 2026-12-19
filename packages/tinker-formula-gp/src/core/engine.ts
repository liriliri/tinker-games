import { sceneryRule, compactGeometry } from '../track/sceneryLod'
import { DEFAULT_QUALITY, QUALITY, type QualityTier } from '../view/quality'
import { snapState, restoreState, type SimSnapshot } from './snapshot'
import { applyDebugFlags } from './debug'
/**
 * FORMULA GP — engine core.
 *
 * Owns the renderer, scene, fixed-timestep sim loop and the `window.__FORMULA__`
 * capture contract: `ready`, `pause()`, `resume()`, `renderFrame(i)` (one
 * 1/60 step), `capture(shot, frame)` (async, deterministic pose), `settle()`
 * (PMREM + shader compile). Shots: chase, cockpit, tv, beauty, wide, grid, wheel, front, hud.
 * `?obcaudit=1` lives in `debug.ts`: its onBeforeCompile patch must be installed
 * on `THREE.Material.prototype` before any material is built.
 */

import * as THREE from 'three'

import {
  assets,
  type CarModel,
  type WheelSet,
} from 'tinker-share/models/vehicles/formula1'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import { Input } from './input'
import { Sky } from '../view/sky'
import { Lighting } from '../view/lighting'
import { PostFX } from '../view/postfx'
import { Circuit } from '../track/circuit'
import { Environment, type EnvironmentDetail } from '../track/environment'

import { OpponentField, AIDriver, type OpponentCar } from '../car/opponents'

import { fullGrid, withLivery } from '../car/teams'

import { CameraRig } from '../view/cameras'
import type { FollowTarget } from '../view/cameras/types'

import { HUD } from '../ui/hud'
import type { CarDot } from '../ui/hudTypes'

import { Particles } from '../view/particles'
import type { ParticleCar } from '../view/particleTypes'

import { EngineAudio } from '../audio/engine'
import { Weather } from '../view/weather'
import { RaceSession } from '../game/session'
import type {
  RaceSnapshot as SessionRaceSnapshot,
  RaceCar,
} from '../game/types'

import { applyWakes } from '../car/vehicle'
import { clamp } from 'tinker-share/lib/math'

export const FIXED_DT = 1 / 60

/** Module-level scratch — nothing on the per-frame path may allocate. */
const _camVel = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _tmp = new THREE.Vector3()

/** Camera modes bolted to the car: onboard treatment (long shutter, vanishing-point smear). */
const ONBOARD_MODES = new Set(['chase', 'cockpit', 'halo', 'bumper'])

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

    for (const child of model.near.children) {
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
      if (model.far) {
        model.far.visible = tier >= 2
        model.near.visible = !model.far.visible
        if (model.far.visible) continue
      }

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
      car.model.near.visible = true
      if (car.model.far) car.model.far.visible = false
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
/** Chunk limit for meshes without a fixed cell width. */
const CHUNK_MAX = 14
/** Metres of bounding-sphere slack: vertex-shader displacement (crowd bob,
 *  grass, tree sway) pops an exact bound at the frustum edge. */
// KNOWN COST: the CSM's last cascade box only fits its frustum slice, so far
// structures lose their self-shadow; the fix is a fifth cascade in lighting.js.
const CHUNK_PAD = 6

// Preserve gameplay objects, animated flags and invisible audio proxies.
const CHUNK_PROTECT = /MarshalPosts|StartLight|Flag/i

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
  near: THREE.BufferGeometry
  far?: THREE.BufferGeometry
  detail: number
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

/** Bucket `n` items by XZ centroid into `want` cells. A uniform grid, not a
 *  k-d tree: most cells of a 4.8 km ribbon are empty, so it is O(n). */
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
      const rule = isInstancedMesh(o) ? sceneryRule(o) : undefined
      const fadeDepth = o.userData.fadeDepth as number | undefined
      if (!o.castShadow && !rule && !fadeDepth) return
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
        near: o.geometry,
        far: compactGeometry(o, rule),
        range: rule?.range ?? Infinity,
        fadeDepth,
        detail: rule?.detail ?? 0,
        shadow: o.castShadow ? (rule?.shadow ?? SHADOW_CAST_RANGE) : 0,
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

interface ShotCamera {
  position: THREE.Vector3
  lookAt: THREE.Vector3
  fov: number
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
  private readonly frameTimes = new Float64Array(60)
  private frameTimeSum = 0
  private frameCount = 0
  private selectedLivery = 0
  private readonly hudRows: SessionRaceSnapshot['standings'] = []
  private readonly hudDots: CarDot[] = []
  readonly lifetime = new AbortController()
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
  /** Latched by the first manual shift. */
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
    this.renderer.setPixelRatio(this.renderRatio(width, height))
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
      mapSizes: QUALITY[this.quality].shadows,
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
    this.rig = new CameraRig(this.camera, {
      circuit: this.circuit,
      replaySeconds:
        new URLSearchParams(location.search).get('replay') === '1' ? 24 : 0,
    })
    this._target = {
      position: this.player.model.group.position,
      quaternion: this.player.model.group.quaternion,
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
      field: { cars: this.field.activeCars },
      circuit: this.circuit,
      environment: this.environment,
      weather: this.weather,
    })

    // Grip from the weather system feeds straight into the tyre model.
    for (const c of this.field.cars) {
      const v = c.vehicle
      const surface = { grip: 1 }
      v.surfaceProbe = () => {
        surface.grip = this.weather.gripAt(v.trackS, v.trackLateral)
        return surface
      }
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
    // The menu starts a formation lap explicitly. Headless runs start on the grid.
    this.session.beginSession('race', { lights: true, formation: false })

    // --- post ----------------------------------------------------------------
    this.postfx = new PostFX(this.renderer, this.scene, this.camera, {
      msaa: 0,
      quality: this.quality,
    })
    // FX hook: soft-particle depth fade reads the GTAO G-buffer; heat haze needs
    // the renderer to blit the framebuffer.
    this.particles.attachRenderer(this.renderer, this.camera, this.postfx)
    applyDebugFlags(this)

    this._bindEvents()
    this._installCaptureAPI()
    this.session._bindEngine()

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
    this.field.setActive(this.field.cars.map((c) => c.index))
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
    this._manualGearbox = false
  }

  configureGrid(driver: number, livery: number) {
    // Keep the player's physics, camera and audio bindings in slot zero.
    const grid = fullGrid()
    ;[grid[0], grid[driver]] = [grid[driver], grid[0]]
    for (const [i, entry] of grid.entries()) {
      const car = this.field.cars[i]
      if (
        car.entry.index === entry.index &&
        (i !== 0 || this.selectedLivery === livery)
      )
        continue
      const paint = i === 0 ? withLivery(entry, livery) : entry
      const model = entry.team.model.createCar(
        paint,
        i === 0 ? 'high' : 'low',
        entry.seat,
        i !== 0,
      )
      this.postfx.releaseObject(car.model.group)
      car.model.group.removeFromParent()
      car.model.dispose()
      car.entry = entry
      car.model = model
      this.scene.add(model.group)
      if (car.ai) {
        car.ai = new AIDriver({
          vehicle: car.vehicle,
          circuit: this.circuit,
          profile: this.field.profile,
          line: this.field.line,
          seed: entry.index,
          name: entry.driver.code,
          entry,
          gridIndex: i,
          fieldSize: grid.length,
        })
      }
    }
    this.entries = grid
    this.selectedLivery = livery
    this._target.position = this.player.model.group.position
    this._target.quaternion = this.player.model.group.quaternion
    this._target.driver = this.player.model.driver.root
    this.weather.setCarMaterials(this.field.cars.map((c) => c.model.materials))
    this._autoDriver = null
    this._manualGearbox = false
    this._autopilot = false
    this._camCut = true
    this.rig.clearReplay()
  }

  _bindEvents(): void {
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

  setQuality(name: QualityTier): void {
    this.quality = name
    const sizes = QUALITY[name].shadows
    this.lighting.mapSizes = sizes
    this.lighting.cascadeLights.forEach((light, i) => {
      const size = sizes[i]
      light.shadow.mapSize.set(size, size)
      light.shadow.map?.setSize(size, size)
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

  // -- simulation ----------------------------------------------------------

  /** One fixed physics/AI/session step. */
  step(dt: number): void {
    const t0 = performance.now()

    this.field.savePoses()
    this.input.update(dt)
    const player = this.player.vehicle

    // The session positions the field throughout formation and owns the grid
    // until lights out. Keep polling input so held pedals work on release.
    const staged = !this.captureShot && this.session.staging
    if (!staged && (!this.captureShot || this.captureAutoDrive)) {
      // The player car is driven by the AI unless a human is providing input.
      const s = this.input.state
      const humanActive =
        Math.abs(s.steer) > 0.02 ||
        s.throttle > 0.02 ||
        s.brake > 0.02 ||
        s.drs ||
        s.ers

      // Latch manual mode until a reset or autopilot takeover.
      const shiftUp = this.input.actions.shiftUp
      const shiftDown = this.input.actions.shiftDown
      if (shiftUp || shiftDown) this._manualGearbox = true

      if (humanActive || ((shiftUp || shiftDown) && !this._autopilot)) {
        player.setControls({
          steer: s.steer,
          throttle: s.throttle,
          brake: s.brake,
          clutch: s.clutch ?? 0,
          drs: s.drs,
          ers: s.ers,
          autoGearbox: !this._manualGearbox,
          shiftUp,
          shiftDown,
        })
        player.drsActive = s.drs && player.drsAvailable
        this._autopilot = false
      } else if (!this._autopilot) {
        this._autopilot = true
        this._manualGearbox = false
      }
      if (this._autopilot) this._driveAutopilot(dt)
    }

    this.input.endFrame()

    if (!staged) {
      applyWakes(this.field.activeCars, this.circuit)
      this.field.update(dt)
    }
    this.session.update(dt)
    this.weather.update(dt, this.field.activeCars, player.position)

    for (const c of this.field.activeCars)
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
    this._autoDriver.update(dt, this.field.activeCars)
  }

  /** Per-render-frame visual updates (interpolation-friendly, no physics). */
  updateVisuals(dt: number, alpha = 1): void {
    const player = this.player.vehicle

    this.field.syncModels(alpha)
    this.sky.update(dt)
    this.environment.update(dt)
    this.session.frontEnd?.update(dt)

    // ORDER IS LOAD BEARING. `rig.update()` writes camera position, orientation
    // and FOV, and `lighting.update()` fits its shadow cascades to the camera
    // FRUSTUM. Metering the cascades before the camera has moved fits them to
    // last frame's view — ~1.5 m behind the car at racing pace. Camera first.
    const rear = !this.frozen && !this.captureShot && this.input.state.lookBack
    if (this.rig.lookBack !== rear) this._camCut = true
    this.rig.lookBack = rear
    this._target.speed = THREE.MathUtils.lerp(
      this.player.previousSpeed,
      player.speed,
      alpha,
    )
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
      this.field.activeCars,
      this.camera,
      this.renderer.domElement.height / this.renderer.getPixelRatio(),
      this.lodEnabled,
    )

    // Select scenery geometry before fitting the shadow cascades.
    this._updateWorldLod()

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
        dt,
        telemetry: player.telemetry,
        race: this.session.snapshot(0, this.hudRows),
        cars: this.session.carDots(this.hudDots),
        playerIndex: 0,
        banner: null,
        flag: this.session.flag,
      })
    }

    this.audio.update(dt)
  }

  /** Use the nearest edge of each static cell to keep close objects detailed. */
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
      if (c.far) {
        const threshold =
          c.detail * scale * (c.mesh.geometry === c.far ? 0.9 : 1.1)
        c.mesh.geometry = distance > threshold ? c.far : c.near
      }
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
    if (this.running || this.lifetime.signal.aborted) return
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

      const times = this.frameTimes
      const slot = this.frameCount++ % times.length
      this.frameTimeSum += dt - times[slot]
      times[slot] = dt
      this.stats.fps =
        Math.min(this.frameCount, times.length) / this.frameTimeSum

      // Discard excess backlog after a stall instead of continually catching up.
      this.accumulator = Math.min(this.accumulator + dt, 5 * FIXED_DT)
      let steps = 0
      while (this.accumulator >= FIXED_DT && steps < 5) {
        if (!this.frozen) this.step(FIXED_DT)
        this.accumulator -= FIXED_DT
        steps++
      }
      const interpolate =
        !this.frozen &&
        !this.captureShot &&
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
    this.carLod.forceFull(this.field.activeCars)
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

  async capture(shot: string, frameIndex = 0) {
    const { capture } = await import('./capture')
    return capture.call(this, shot, frameIndex)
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
    if (this.lifetime.signal.aborted) return
    this.pause()
    this._simBaseline = null
    this.ready = false
    if (this._api) this._api.ready = false
    this.lifetime.abort()
    if (window.__FORMULA__ === this._api) delete window.__FORMULA__
    if (window.FORMULA_ENGINE === this) delete window.FORMULA_ENGINE
    this.session.dispose()
    this.rig.dispose()
    window.removeEventListener('resize', this._onResize)
    this.input.dispose()
    this.hud.dispose()
    this.particles.dispose()
    this.audio.dispose()
    this.weather.dispose()
    this.field.dispose()
    this.postfx.dispose()
    this.lighting.dispose()
    this.sky.dispose()
    this.renderer.domElement.remove()
    assets.dispose()
    this.renderer.dispose()
  }
}
