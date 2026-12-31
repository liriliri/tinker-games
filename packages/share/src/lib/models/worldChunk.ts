import * as THREE from 'three'

// An InstancedMesh has one bounding sphere, so instancing a set across a large map makes it uncullable: split, don't merge.

/** Below this a mesh is already cheap enough that another draw call costs more. */
const CHUNK_MIN_TRIS = 12000
/** Target triangles per chunk: triangle savings flatten over a wide range while draw-call cost grows linearly with chunk count. */
const CHUNK_TARGET_TRIS = 16000
const CHUNK_MAX = 14
/** Metres of bounding-sphere slack: vertex-shader displacement pops an exact bound at the frustum edge. */
export const CHUNK_PAD = 6

const DEFAULT_SHADOW_RANGE = 620
const DEFAULT_PROTECT = /StartLight|Flag/i

const _bsA = new THREE.Sphere()
const _boxA = new THREE.Box3()
const _vA = new THREE.Vector3()
const _mA = new THREE.Matrix4()

interface NumericArray {
  readonly length: number
  [index: number]: number
}

export interface WorldChunkRule {
  cell?: number
  range?: number
  shadow?: number
}

export interface ChunkWorldOptions<
  TLod = unknown,
  TRule extends WorldChunkRule = WorldChunkRule,
> {
  meshChunkCount?: (mesh: THREE.Mesh) => number | undefined
  partitions?: ReadonlyMap<THREE.Mesh, Uint32Array[] | null>
  shadowRange?: number
  protect?: RegExp
  ruleFor?: (mesh: THREE.InstancedMesh) => TRule | undefined
  levelsFor?: (
    mesh: THREE.Mesh | THREE.InstancedMesh,
    rule: TRule | undefined,
  ) => TLod | undefined
}

export interface WorldChunk<TLod = unknown> {
  mesh: THREE.Mesh | THREE.InstancedMesh
  sphere: THREE.Sphere
  lod?: TLod
  range: number
  fadeDepth?: number
  shadow: number
}

export interface ChunkWorldResult<TLod = unknown> {
  chunks: WorldChunk<TLod>[]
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

export type WorldPartitionInput =
  | {
      kind: 'instances'
      matrices: Float32Array
      count: number
      want: number
      cell?: number
    }
  | {
      kind: 'triangles'
      positions: THREE.TypedArray
      index?: THREE.TypedArray
      count: number
      want: number
    }

export function partitionWorldMesh(
  input: WorldPartitionInput,
): Uint32Array[] | null {
  const { count, want } = input
  const cx = new Float32Array(count)
  const cz = new Float32Array(count)
  if (input.kind === 'instances') {
    for (let i = 0; i < count; i++) {
      cx[i] = input.matrices[i * 16 + 12]
      cz[i] = input.matrices[i * 16 + 14]
    }
    return bucketXZ(count, cx, cz, want, input.cell)
  }

  const { index, positions } = input
  for (let i = 0; i < count; i++) {
    const t = i * 3
    const a = (index ? index[t] : t) * 3
    const b = (index ? index[t + 1] : t + 1) * 3
    const c = (index ? index[t + 2] : t + 2) * 3
    cx[i] = (positions[a] + positions[b] + positions[c]) / 3
    cz[i] = (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3
  }
  return bucketXZ(count, cx, cz, want)
}

function partitionInput(
  mesh: THREE.Mesh,
  ruleFor?: (mesh: THREE.InstancedMesh) => WorldChunkRule | undefined,
  meshChunkCount?: (mesh: THREE.Mesh) => number | undefined,
): WorldPartitionInput | null {
  if (mesh.userData.keepWhole) return null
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
    const rule = ruleFor?.(mesh)
    if (!rule && (n < 16 || baseTris * n < CHUNK_MIN_TRIS)) return null
    const want = Math.min(
      CHUNK_MAX,
      Math.max(2, Math.round((baseTris * n) / CHUNK_TARGET_TRIS)),
    )
    return {
      kind: 'instances',
      matrices: mesh.instanceMatrix.array as Float32Array,
      count: n,
      want,
      cell: rule?.cell,
    }
  }

  if (baseTris < CHUNK_MIN_TRIS) return null
  const count = baseTris | 0
  const want =
    meshChunkCount?.(mesh) ??
    Math.min(CHUNK_MAX, Math.max(2, Math.round(count / CHUNK_TARGET_TRIS)))
  return {
    kind: 'triangles',
    positions: pos.array,
    index: geo.index?.array,
    count,
    want,
  }
}

function worldMeshes(root: THREE.Object3D, protect: RegExp): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = []
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    if (!o.visible || !o.parent?.visible) return
    let cur: THREE.Object3D | null = o
    while (cur && cur !== root.parent) {
      if (protect.test(cur.name || '')) return
      cur = cur.parent
    }
    meshes.push(o)
  })
  return meshes
}

export function worldPartitionJobs<TRule extends WorldChunkRule>(
  roots: readonly THREE.Object3D[],
  options: Pick<
    ChunkWorldOptions<unknown, TRule>,
    'protect' | 'ruleFor' | 'meshChunkCount'
  >,
): Map<THREE.Mesh, WorldPartitionInput> {
  const jobs = new Map<THREE.Mesh, WorldPartitionInput>()
  for (const root of roots) {
    for (const mesh of worldMeshes(root, options.protect ?? DEFAULT_PROTECT)) {
      const input = partitionInput(
        mesh,
        options.ruleFor,
        options.meshChunkCount,
      )
      if (input) jobs.set(mesh, input)
    }
  }
  return jobs
}

function chunkMesh(
  mesh: THREE.Mesh,
  buckets: Uint32Array[],
): (THREE.Mesh | THREE.InstancedMesh)[] {
  const geo = mesh.geometry
  const mat = mesh.material as THREE.Material
  if (mesh instanceof THREE.InstancedMesh) {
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

  const pos = geo.attributes.position as THREE.BufferAttribute
  const idx = geo.index
  const at = (t: number, c: number): number =>
    idx ? idx.getX(t * 3 + c) : t * 3 + c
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
export function chunkWorld<
  TLod = unknown,
  TRule extends WorldChunkRule = WorldChunkRule,
>(
  roots: readonly THREE.Object3D[],
  options: ChunkWorldOptions<TLod, TRule> = {},
): ChunkWorldResult<TLod> {
  const {
    shadowRange = DEFAULT_SHADOW_RANGE,
    protect = DEFAULT_PROTECT,
    ruleFor,
    levelsFor,
  } = options
  const chunks: WorldChunk<TLod>[] = []
  const log: string[] = []
  let replaced = 0,
    before = 0,
    after = 0
  for (const root of roots) {
    root.updateMatrixWorld(true)
    for (const o of worldMeshes(root, protect)) {
      before++
      const prepared = options.partitions?.get(o)
      const input =
        prepared === undefined
          ? partitionInput(o, ruleFor, options.meshChunkCount)
          : null
      const buckets =
        prepared === undefined ? input && partitionWorldMesh(input) : prepared
      const parts = buckets && chunkMesh(o, buckets)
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
      const rule = o instanceof THREE.InstancedMesh ? ruleFor?.(o) : undefined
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
        lod: levelsFor?.(o, rule),
        range: rule?.range ?? Infinity,
        fadeDepth,
        shadow: o.castShadow ? (rule?.shadow ?? shadowRange) : 0,
        sphere: _bsA.copy(local).clone().applyMatrix4(o.matrixWorld),
      })
    })
  }
  return { chunks, replaced, before, after, log }
}
