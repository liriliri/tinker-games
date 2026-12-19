import type * as THREE from 'three'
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
  'standings',
  'def',
  // The circuit never changes and setState reseeds the entire water field.
  '_cellSample',
  '_cellLane',
  '_mapData',
  '_liveCells',
  'brakeWeight',
  'basin',
  'water',
  'usage',
  'rubber',
  'lineDist',
  'laneOffset',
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
export function snapState(o: unknown, depth = 4): SnapTree | null {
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
export function restoreState(
  o: unknown,
  snap: SnapTree | null,
  depth = 4,
): void {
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

export interface SimSnapshot {
  cars: {
    vehicle: SnapTree | null
    ai: SnapTree | null
    record: SnapTree | null
  }[]
  field: SnapTree | null
  session: SnapTree | null
  weather: SnapTree | null
}
