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
} from '../../../../textures/share/surface'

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
