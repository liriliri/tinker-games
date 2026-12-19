/**
 * FORMULA GP — procedural asset registry.
 *
 * There are no files to load: every geometry, material and texture is baked in
 * JS. This registry exists so those bakes happen exactly once and can be
 * disposed as a unit. ALWAYS go through it for anything shared between
 * modules. Keys are namespaced with '/'.
 */

import * as THREE from 'three'
import {
  setTextureAnisotropy,
  disposeAll as disposeTextures,
} from './procedural'

/** Shape of a value that the registry may dispose of. */
interface DisposableAsset {
  isBufferGeometry?: boolean
  isMaterial?: boolean
  isTexture?: boolean
  dispose?: () => void
}

/** One entry in the bake-time budget report returned by `slowest()`. */
interface BakeTiming {
  key: string
  ms: number
}

/** Counts of memoised assets by key prefix. */
interface AssetStats {
  total: number
  geo: number
  mat: number
  tex: number
  other: number
}

class AssetRegistry {
  items: Map<string, unknown>
  timings: Map<string, number>
  renderer: THREE.WebGLRenderer | null

  constructor() {
    this.items = new Map()
    this.timings = new Map()
    this.renderer = null
  }

  /** Wire the renderer so texture anisotropy matches hardware limits. */
  attachRenderer(renderer: THREE.WebGLRenderer): void {
    this.renderer = renderer
    setTextureAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()))
  }

  /** Memoised factory. `factory` runs at most once per key. */
  get<T>(key: string, factory: () => T): T {
    let v = this.items.get(key) as T | undefined
    if (v === undefined) {
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0
      v = factory()
      this.timings.set(
        key,
        (typeof performance !== 'undefined' ? performance.now() : 0) - t0,
      )
      this.items.set(key, v)
    }
    return v
  }

  geometry<T>(key: string, factory: () => T): T {
    return this.get(`geo:${key}`, factory)
  }

  material<T>(key: string, factory: () => T): T {
    return this.get(`mat:${key}`, factory)
  }

  texture<T>(key: string, factory: () => T): T {
    return this.get(`tex:${key}`, factory)
  }

  has(key: string): boolean {
    return this.items.has(key)
  }

  /** Bakes that took longer than `ms`, slowest first — for load-time budgeting. */
  slowest(n = 10): BakeTiming[] {
    return [...this.timings.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([k, ms]) => ({ key: k, ms: +ms.toFixed(1) }))
  }

  stats(): AssetStats {
    let geo = 0,
      mat = 0,
      tex = 0,
      other = 0
    for (const k of this.items.keys()) {
      if (k.startsWith('geo:')) geo++
      else if (k.startsWith('mat:')) mat++
      else if (k.startsWith('tex:')) tex++
      else other++
    }
    return { total: this.items.size, geo, mat, tex, other }
  }

  dispose(): void {
    for (const v of this.items.values()) {
      if (!v) continue
      const d = v as DisposableAsset
      if (d.isBufferGeometry || d.isMaterial || d.isTexture) d.dispose?.()
      else if (Array.isArray(v)) {
        const list = v as unknown[]
        list.forEach((x) => {
          const item = x as DisposableAsset | null | undefined
          item?.dispose?.()
        })
      }
    }
    this.items.clear()
    this.timings.clear()
    disposeTextures()
  }
}

/** The one registry the game uses. */
export const assets = new AssetRegistry()

/** Options accepted by `loft`. */
interface LoftOptions {
  closed?: boolean
  caps?: boolean
}

/**
 * Lofts a surface through an ordered list of cross-sections. Every section must
 * contain the SAME number of points, ordered consistently.
 */
export function loft(
  sections: THREE.Vector3[][],
  o: LoftOptions = {},
): THREE.BufferGeometry {
  const { closed = false, caps = false } = o
  const rows = sections.length
  const cols = sections[0].length
  const ringClosed = closed
  const colCount = ringClosed ? cols + 1 : cols

  const pos = new Float32Array(rows * colCount * 3)
  const uv = new Float32Array(rows * colCount * 2)
  let p = 0,
    t = 0
  for (let r = 0; r < rows; r++) {
    const sec = sections[r]
    for (let c = 0; c < colCount; c++) {
      const v = sec[c % cols]
      pos[p++] = v.x
      pos[p++] = v.y
      pos[p++] = v.z
      uv[t++] = c / (colCount - 1)
      uv[t++] = r / (rows - 1)
    }
  }

  const idx: number[] = []
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < colCount - 1; c++) {
      const a = r * colCount + c
      const b = a + 1
      const d = a + colCount
      const e = d + 1
      // Winding: (ring tangent) x (row direction) must point OUT of the surface.
      idx.push(a, b, d, b, e, d)
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(idx)

  if (caps) {
    // Fan-cap the first and last rings around their centroid.
    const extra: number[] = []
    const positions: number[] = [...pos]
    const uvs: number[] = [...uv]
    const addCap = (ringStart: number, reverse: boolean): void => {
      const cx = new THREE.Vector3()
      for (let c = 0; c < cols; c++) {
        cx.x += pos[(ringStart + c) * 3]
        cx.y += pos[(ringStart + c) * 3 + 1]
        cx.z += pos[(ringStart + c) * 3 + 2]
      }
      cx.divideScalar(cols)
      const ci = positions.length / 3
      positions.push(cx.x, cx.y, cx.z)
      uvs.push(0.5, 0.5)
      for (let c = 0; c < cols; c++) {
        const a = ringStart + c
        const b = ringStart + ((c + 1) % cols)
        if (reverse) extra.push(ci, a, b)
        else extra.push(ci, b, a)
      }
    }
    addCap(0, true)
    addCap((rows - 1) * colCount, false)
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    g.setIndex([...idx, ...extra])
  }

  g.computeVertexNormals()
  return g
}

/** Options accepted by `superellipse`. */
interface SuperellipseOptions {
  centre?: THREE.Vector3
  yScaleTop?: number
  yScaleBottom?: number
  flatBottom?: number
}

/**
 * Builds a closed ring of points for a superellipse ("squircle") cross-section.
 * The workhorse for F1 bodywork: n=2 is an ellipse, n=4 is a rounded box, n=8
 * is nearly rectangular.
 */
export function superellipse(
  count: number,
  halfWidth: number,
  halfHeight: number,
  n = 3,
  {
    centre = new THREE.Vector3(),
    yScaleTop = 1,
    yScaleBottom = 1,
    flatBottom = 0,
  }: SuperellipseOptions = {},
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const ca = Math.cos(a),
      sa = Math.sin(a)
    const x = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n) * halfWidth
    let y = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n) * halfHeight
    y *= y >= 0 ? yScaleTop : yScaleBottom
    if (y < 0) y = Math.max(y, -halfHeight * yScaleBottom * (1 - flatBottom))
    pts.push(new THREE.Vector3(centre.x + x, centre.y + y, centre.z))
  }
  return pts
}

/** Merge a list of BufferGeometries that share an attribute layout. */
export function mergeGeometries(
  list: THREE.BufferGeometry[],
): THREE.BufferGeometry {
  let indexOffset = 0
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    indices: number[] = []
  for (const g of list) {
    // Both branches handle an indexed AND a non-indexed source, so nothing
    // needs converting first.
    const gg = g
    const pos = gg.getAttribute('position')
    const nor = gg.getAttribute('normal')
    const uv = gg.getAttribute('uv')
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      if (nor) normals.push(nor.getX(i), nor.getY(i), nor.getZ(i))
      if (uv) uvs.push(uv.getX(i), uv.getY(i))
      else uvs.push(0, 0)
    }
    const idx = gg.index
    if (idx)
      for (let i = 0; i < idx.count; i++)
        indices.push(idx.getX(i) + indexOffset)
    else for (let i = 0; i < pos.count; i++) indices.push(i + indexOffset)
    indexOffset += pos.count
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  if (normals.length)
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  out.setIndex(indices)
  if (!normals.length) out.computeVertexNormals()
  return out
}

/** Recursively enable shadow casting/receiving on a subtree. */
export function setShadows<T extends THREE.Object3D>(
  root: T,
  cast = true,
  receive = true,
): T {
  root.traverse((o) => {
    const m = o as THREE.Object3D & {
      isMesh?: boolean
      isInstancedMesh?: boolean
    }
    if (m.isMesh || m.isInstancedMesh) {
      m.castShadow = cast
      m.receiveShadow = receive
    }
  })
  return root
}
