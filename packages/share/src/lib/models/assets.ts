import * as THREE from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import {
  cloneMaps,
  setRepeat,
  type MaterialMaps,
  setTextureAnisotropy,
  disposeAll as disposeTextures,
} from '../../lib/textures/surface'

interface DisposableAsset {
  isBufferGeometry?: boolean
  isMaterial?: boolean
  isTexture?: boolean
  dispose?: () => void
}

interface BakeTiming {
  key: string
  ms: number
}

interface AssetStats {
  total: number
  geo: number
  mat: number
  tex: number
  other: number
}

// Shared assets live until registry disposal. Individual cars own their material clones.
class AssetRegistry {
  private readonly releases = new Map<string, () => void>()
  items: Map<string, unknown>
  timings: Map<string, number>
  renderer: WebGPURenderer | null

  constructor() {
    this.items = new Map()
    this.timings = new Map()
    this.renderer = null
  }

  attachRenderer(renderer: WebGPURenderer): void {
    this.renderer = renderer
    setTextureAnisotropy(Math.min(8, renderer.getMaxAnisotropy()))
  }

  get<T>(key: string, factory: () => T, release?: (value: T) => void): T {
    let v = this.items.get(key) as T | undefined
    if (v === undefined) {
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0
      const value = factory()
      v = value
      if (release) this.releases.set(key, () => release(value))
      this.timings.set(
        key,
        (typeof performance !== 'undefined' ? performance.now() : 0) - t0,
      )
      this.items.set(key, v)
    }
    return v
  }

  maps<T extends object>(key: string, factory: () => T): T {
    return this.get(key, factory, (maps) => {
      for (const value of new Set(Object.values(maps))) {
        if (value?.isTexture) value.dispose()
      }
    })
  }

  geometry<T>(key: string, factory: () => T, release?: (value: T) => void): T {
    return this.get(`geo:${key}`, factory, release)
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
    for (const [key, v] of this.items) {
      const release = this.releases.get(key)
      if (release) {
        release()
        continue
      }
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
    this.releases.clear()
    this.items.clear()
    this.timings.clear()
    disposeTextures()
  }
}

export const assets = new AssetRegistry()

/** Cache a cloned texture set with its UV repeat set for world-space tiling. */
export function tiledMaps(
  key: string,
  create: () => MaterialMaps,
  repeatU = 1,
  repeatV = repeatU,
): MaterialMaps {
  return assets.get(key, () => setRepeat(cloneMaps(create()), repeatU, repeatV))
}
