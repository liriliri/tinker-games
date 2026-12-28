/**
 * Shared procedural texture library. Everything is generated
 * here; no downloaded assets. Generators are deterministic (seeded through
 * `./noise.ts`) and memoised.
 *
 * CONTRACT: surface generators return a `MaterialMaps` — `map` (albedo, sRGB),
 * `normalMap` (tangent-space, OpenGL +Y), `ormMap` (R=AO G=roughness
 * B=metalness, glTF ORM packing) with `aoMap`/`roughnessMap`/`metalnessMap`
 * aliasing it, plus `normalScale`, `size` (px/side), `worldSize` (m at
 * repeat=1) and `meanColor` (linear tile-average albedo).
 *
 * TILING RULE: textures are SHARED between callers, so `texture.repeat` is
 * shared too. For a different tiling call `cloneMaps(maps)` first (a cheap
 * Texture clone reusing the same GPU image); `setRepeat` is only safe on a
 * clone or on a generator result requested with a unique `key`.
 *
 * Cached sprite generators return a single THREE.Texture. All noise tiles
 * seamlessly: u,v are periodic in [0,1).
 */

import * as THREE from 'three'
import { dataToTexture, sobelNormalBytes, toByte } from './texture'
import { defineTexture } from '../../textures/defineTexture'
import type { CachedSurfaceOptions, TextureInfo } from '../../textures/types'

export interface MaterialMaps {
  map: THREE.DataTexture
  normalMap: THREE.DataTexture
  ormMap: THREE.DataTexture
  readonly aoMap: THREE.DataTexture
  readonly roughnessMap: THREE.DataTexture
  readonly metalnessMap: THREE.DataTexture
  normalScale: THREE.Vector2
  size: number
  worldSize: number
  meanColor: THREE.Vector3
}

interface SurfaceSample {
  r: number
  g: number
  b: number
  h: number
  ao: number
  rough: number
  metal: number
}

export type RGB = readonly [number, number, number]

const _cache = new Map<string, unknown>()
export let textureAnisotropy = 8

function isTexture(v: unknown): v is THREE.Texture {
  return (
    typeof v === 'object' &&
    v !== null &&
    (v as { isTexture?: boolean }).isTexture === true
  )
}

function hasMaps(
  v: unknown,
): v is Pick<MaterialMaps, 'map' | 'normalMap' | 'ormMap'> {
  return (
    typeof v === 'object' &&
    v !== null &&
    'map' in v &&
    'normalMap' in v &&
    'ormMap' in v
  )
}

export function setTextureAnisotropy(a: number): void {
  textureAnisotropy = a
  for (const v of _cache.values()) {
    if (isTexture(v)) v.anisotropy = a
    else if (hasMaps(v)) {
      v.map.anisotropy = a
      v.normalMap.anisotropy = a
      v.ormMap.anisotropy = a
    }
  }
}

export function cached<T>(key: string, make: () => T): T {
  let v = _cache.get(key) as T | undefined
  if (v === undefined) {
    v = make()
    _cache.set(key, v)
  }
  return v
}

export function readCache(): ReadonlyMap<string, unknown> {
  return _cache
}

/** Free every baked texture. Only the engine teardown should call this. */
export function disposeAll(): void {
  for (const v of _cache.values()) {
    if (isTexture(v)) v.dispose()
    else if (hasMaps(v)) {
      v.map.dispose()
      v.normalMap.dispose()
      v.ormMap.dispose()
    }
  }
  _cache.clear()
}

/**
 * Create a data texture with the current anisotropy setting.
 *
 * The bytes go through the shared helper in `lib/textures/texture`; only the
 * anisotropy is decided here, because it follows the renderer the asset
 * registry was wired to.
 */
export function dataTexture(
  bytes: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace,
): THREE.DataTexture {
  return dataToTexture(bytes, size, colorSpace, textureAnisotropy)
}

const _srgbLut = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  _srgbLut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}
const srgbToLinear = (byte: number): number => _srgbLut[byte]

export interface SurfacePixels {
  albedo: Uint8Array
  normal: Uint8Array
  orm: Uint8Array
  size: number
  worldSize: number
  meanColor: [number, number, number]
}

/** A surface recipe shared by synchronous callers and worker jobs. */
export function defineSurfaceTexture<Options extends CachedSurfaceOptions>(
  info: TextureInfo & { type: 'surface' },
  plan: (options?: Options) => { key: string; bake: () => SurfacePixels },
) {
  return defineTexture({
    ...info,
    create(options?: Options): MaterialMaps {
      const { key, bake } = plan(options)
      return cached(key, () => materialMapsFromPixels(bake()))
    },
    bake(options?: Options): SurfacePixels {
      return plan(options).bake()
    },
    fromPixels(options: Options, pixels: SurfacePixels): MaterialMaps {
      return cached(plan(options).key, () => materialMapsFromPixels(pixels))
    },
  })
}

/** Transfer the pixel buffers with postMessage to avoid copying full maps. */
export function surfacePixelTransfers(pixels: SurfacePixels): Transferable[] {
  return [pixels.albedo.buffer, pixels.normal.buffer, pixels.orm.buffer]
}

export function bakeSurfacePixels(
  size: number,
  normalStrength: number,
  worldSize: number,
  fn: (u: number, v: number, out: SurfaceSample) => void,
  heightInAlbedoAlpha = false,
): SurfacePixels {
  const albedo = new Uint8Array(size * size * 4)
  const orm = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)
  const out: SurfaceSample = {
    r: 0.5,
    g: 0.5,
    b: 0.5,
    h: 0.5,
    ao: 1,
    rough: 0.8,
    metal: 0,
  }
  let mr = 0
  let mg = 0
  let mb = 0
  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      out.r = out.g = out.b = 0.5
      out.h = 0.5
      out.ao = 1
      out.rough = 0.8
      out.metal = 0
      fn(u, v, out)
      const i = (y * size + x) * 4
      albedo[i] = toByte(out.r)
      albedo[i + 1] = toByte(out.g)
      albedo[i + 2] = toByte(out.b)
      albedo[i + 3] = heightInAlbedoAlpha ? toByte(out.h) : 255
      orm[i] = toByte(out.ao)
      orm[i + 1] = toByte(out.rough)
      orm[i + 2] = toByte(out.metal)
      orm[i + 3] = 255
      height[y * size + x] = out.h
      mr += srgbToLinear(albedo[i])
      mg += srgbToLinear(albedo[i + 1])
      mb += srgbToLinear(albedo[i + 2])
    }
  }
  const inv = 1 / (size * size)
  return {
    albedo,
    normal: sobelNormalBytes(height, size, size, normalStrength),
    orm,
    size,
    worldSize,
    meanColor: [mr * inv, mg * inv, mb * inv],
  }
}

function materialMapsFromPixels(pixels: SurfacePixels): MaterialMaps {
  const { albedo, normal, orm, size, worldSize, meanColor } = pixels
  return {
    map: dataTexture(albedo, size, THREE.SRGBColorSpace),
    normalMap: dataTexture(normal, size, THREE.NoColorSpace),
    ormMap: dataTexture(orm, size, THREE.NoColorSpace),
    size,
    worldSize,
    normalScale: new THREE.Vector2(1, 1),
    meanColor: new THREE.Vector3(...meanColor),
    get aoMap() {
      return this.ormMap
    },
    get roughnessMap() {
      return this.ormMap
    },
    get metalnessMap() {
      return this.ormMap
    },
  }
}

export function mapsToMaterial(
  m: MaterialMaps,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterialParameters {
  return {
    map: m.map,
    normalMap: m.normalMap,
    normalScale: m.normalScale.clone(),
    aoMap: m.ormMap,
    roughnessMap: m.ormMap,
    metalnessMap: m.ormMap,
    roughness: 1,
    metalness: 1,
    ...extra,
  }
}

export function setRepeat(
  m: MaterialMaps,
  x: number,
  y: number = x,
): MaterialMaps {
  m.map.repeat.set(x, y)
  m.normalMap.repeat.set(x, y)
  m.ormMap.repeat.set(x, y)
  return m
}

export function cloneMaps(m: MaterialMaps): MaterialMaps {
  const c: MaterialMaps = {
    map: m.map.clone(),
    normalMap: m.normalMap.clone(),
    ormMap: m.ormMap.clone(),
    size: m.size,
    worldSize: m.worldSize,
    normalScale: m.normalScale.clone(),
    meanColor: (m.meanColor ?? new THREE.Vector3(0.5, 0.5, 0.5)).clone(),
    get aoMap() {
      return this.ormMap
    },
    get roughnessMap() {
      return this.ormMap
    },
    get metalnessMap() {
      return this.ormMap
    },
  }
  c.map.needsUpdate = c.normalMap.needsUpdate = c.ormMap.needsUpdate = true
  return c
}
