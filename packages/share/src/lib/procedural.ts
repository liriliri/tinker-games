/**
 * FORMULA GP — shared procedural texture library. Everything is generated
 * here; no downloaded assets. Generators are deterministic (seeded through
 * `src/core/rng.ts`) and memoised.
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
 * Sprite/decal generators return a single THREE.Texture. All noise tiles
 * seamlessly: u,v are periodic in [0,1).
 */

import * as THREE from 'three'
import {
  fbm,
  worley,
  valueNoise,
  makeRng,
  hashSeed,
  clamp,
  lerp,
  smoothstep,
  type FbmOptions,
} from './rng'

export type Canvas2D = HTMLCanvasElement | OffscreenCanvas
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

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

type RGB = readonly [number, number, number]

const _cache = new Map<string, unknown>()
let _anisotropy = 8

// Pre-planned noise. `rng.js`'s `fbm`/`worley` build a TEMPLATE-STRING cache key
// on every call: at 2048^2 the asphalt bake makes ~50 M throwaway strings and
// spends 3.1 s in the garbage collector instead of ~0.9 s of arithmetic.

const _latPlan = new Map<number, Float32Array>()

function latticeFor(n: number, seed: number): Float32Array {
  const k = n * 131071 + seed
  let l = _latPlan.get(k)
  if (!l) {
    const r = makeRng(seed)
    l = new Float32Array(n * n)
    for (let i = 0; i < l.length; i++) l[i] = r()
    _latPlan.set(k, l)
  }
  return l
}

interface FbmPlan {
  ls: Float32Array[]
  ns: number[]
  amps: number[]
  inv: number
}

function fbmPlan({
  freq = 8,
  octaves = 5,
  gain = 0.5,
  lacunarity = 2,
  seed = 1,
}: FbmOptions = {}): FbmPlan {
  const ls: Float32Array[] = []
  const ns: number[] = []
  const amps: number[] = []
  let amp = 1
  let norm = 0
  let f = freq
  for (let o = 0; o < octaves; o++) {
    const n = Math.max(2, Math.round(f))
    ns.push(n)
    ls.push(latticeFor(n, seed + o * 7919))
    amps.push(amp)
    norm += amp
    amp *= gain
    f *= lacunarity
  }
  return { ls, ns, amps, inv: 1 / norm }
}

function fbmAt(p: FbmPlan, x: number, y: number): number {
  let sum = 0
  for (let o = 0; o < p.ns.length; o++) {
    const n = p.ns[o]
    sum += p.amps[o] * valueNoise(p.ls[o], n, x * n, y * n)
  }
  return sum * p.inv
}

const _chipPlan = new Map<number, Float32Array>()

function chipPlan(cells: number, seed: number): Float32Array {
  const k = cells * 1000003 + seed * 7919
  let p = _chipPlan.get(k)
  if (!p) {
    const r = makeRng((seed ^ 0x9e3779b9) >>> 0)
    p = new Float32Array(cells * cells * 4)
    for (let i = 0; i < p.length; i += 4) {
      p[i] = r()
      p[i + 1] = r()
      p[i + 2] = r()
      const rad = 0.55 + 1.1 * r() * r()
      p[i + 3] = 1 / (rad * rad)
    }
    _chipPlan.set(k, p)
  }
  return p
}

function chipAt(
  pts: Float32Array,
  cells: number,
  x: number,
  y: number,
  out: Float32Array,
): void {
  const cx = Math.floor(x * cells)
  const cy = Math.floor(y * cells)
  let best = 1e9
  let bi = 2
  for (let dy = -1; dy <= 1; dy++) {
    const gy = (((cy + dy) % cells) + cells) % cells
    const row = gy * cells
    for (let dx = -1; dx <= 1; dx++) {
      const gx = (((cx + dx) % cells) + cells) % cells
      const i = (row + gx) * 4
      const px = (cx + dx + pts[i]) / cells - x
      const py = (cy + dy + pts[i + 1]) / cells - y
      const d = (px * px + py * py) * pts[i + 3]
      if (d < best) {
        best = d
        bi = i + 2
      }
    }
  }
  out[0] = Math.min(1, Math.sqrt(best) * cells)
  out[1] = pts[bi]
}

const _chipA = new Float32Array(2)
const _chipB = new Float32Array(2)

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
  _anisotropy = a
  for (const v of _cache.values()) {
    if (isTexture(v)) v.anisotropy = a
    else if (hasMaps(v)) {
      v.map.anisotropy = a
      v.normalMap.anisotropy = a
      v.ormMap.anisotropy = a
    }
  }
}

function cached<T>(key: string, make: () => T): T {
  let v = _cache.get(key) as T | undefined
  if (v === undefined) {
    v = make()
    _cache.set(key, v)
  }
  return v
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

export function dataTexture(
  bytes: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace,
): THREE.DataTexture {
  const t = new THREE.DataTexture(
    bytes,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  )
  t.colorSpace = colorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = _anisotropy
  t.needsUpdate = true
  return t
}

const b = (v: number): number => clamp(Math.round(v * 255), 0, 255)

const _srgbLut = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  _srgbLut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}
const srgbToLinear = (byte: number): number => _srgbLut[byte]

function bakeSurface(
  size: number,
  normalStrength: number,
  worldSize: number,
  fn: (u: number, v: number, out: SurfaceSample) => void,
): MaterialMaps {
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
      albedo[i] = b(out.r)
      albedo[i + 1] = b(out.g)
      albedo[i + 2] = b(out.b)
      albedo[i + 3] = 255
      orm[i] = b(out.ao)
      orm[i + 1] = b(out.rough)
      orm[i + 2] = b(out.metal)
      orm[i + 3] = 255
      height[y * size + x] = out.h
      mr += srgbToLinear(albedo[i])
      mg += srgbToLinear(albedo[i + 1])
      mb += srgbToLinear(albedo[i + 2])
    }
  }
  const inv = 1 / (size * size)
  const maps: MaterialMaps = {
    map: dataTexture(albedo, size, THREE.SRGBColorSpace),
    normalMap: normalFromHeight(height, size, normalStrength),
    ormMap: dataTexture(orm, size, THREE.NoColorSpace),
    size,
    worldSize,
    normalScale: new THREE.Vector2(1, 1),
    meanColor: new THREE.Vector3(mr * inv, mg * inv, mb * inv),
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
  return maps
}

export function sobelNormalBytes(
  h: Float32Array,
  width: number,
  height: number,
  strength: number,
): Uint8Array {
  const px = new Uint8Array(width * height * 4)
  const at = (x: number, y: number): number =>
    h[
      (((y % height) + height) % height) * width +
        (((x % width) + width) % width)
    ]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx =
        at(x + 1, y - 1) +
        2 * at(x + 1, y) +
        at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1))
      const dy =
        at(x - 1, y + 1) +
        2 * at(x, y + 1) +
        at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x + 1, y - 1))
      const nx = -dx * strength
      const ny = -dy * strength
      const nz = 1
      const inv = 1 / Math.hypot(nx, ny, nz)
      const i = (y * width + x) * 4
      px[i] = b(nx * inv * 0.5 + 0.5)
      px[i + 1] = b(ny * inv * 0.5 + 0.5)
      px[i + 2] = b(nz * inv * 0.5 + 0.5)
      px[i + 3] = 255
    }
  }
  return px
}

function normalFromHeight(
  h: Float32Array,
  size: number,
  strength = 2,
): THREE.DataTexture {
  return dataTexture(
    sobelNormalBytes(h, size, size, strength),
    size,
    THREE.NoColorSpace,
  )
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

interface AsphaltOptions {
  size?: number
  wear?: number
  coarse?: number
  key?: string
}

/**
 * Race-surface asphalt. 4 m of world per tile. FOUR THINGS ARE CALIBRATED
 * HERE — leave them alone unless you have measured a real surface course.
 *
 * 1. AGGREGATE SIZE. Chip pitch is `4 / (143 * coarse)`; `coarse: 2.1` lands
 *    on 300 cells = 13 mm (SMA 0/11) plus a finer 8 mm layer at 485 cells.
 * 2. ALBEDO IS BIMODAL, NOT A RAMP. `chipTone` draws each chip from a two-lobe
 *    distribution over 0.07..0.29 (dark basalt / light quartzite in near-black
 *    bitumen). Unlike relief that survives minification: mip level n averages
 *    a random subset of chips, so the variance falls as 1/N, not to a constant.
 * 3. NO LOW-FREQUENCY CONTENT IN THE TILE — anything below ~1/4 of the tile is
 *    a repeating 4 m blob, which reads as a tiling seam. Macro tone, patches,
 *    tar seams and the racing line live in WORLD space (`track/circuit.js`).
 * 4. NORMAL STRENGTH. The Sobel returns `8 * dh/dtexel`, so a PHYSICAL slope
 *    needs `strength = H * size / (8 * worldSize)`. ~4 mm of relief gives 0.128
 *    at 1024 px; 0.30 is a deliberate 2.3x exaggeration so chips still read
 *    under a flat sky.
 *
 * No tar seams: isotropic ridged noise makes wandering closed loops, and a crack
 * seal is a nearly straight line. `track/circuit.js` lays real ones.
 */
export function asphalt(o: AsphaltOptions = {}): MaterialMaps {
  const { size = 1024, wear = 0.45, coarse = 1 } = o
  const cells = Math.max(8, Math.round(143 * coarse)) // 13 mm
  const cellsF = Math.max(10, Math.round(cells * 1.618)) // 8 mm, incommensurate
  const pCoarse = chipPlan(cells, 11)
  const pFine = chipPlan(cellsF, 29)
  const pGrit = fbmPlan({ freq: 190, octaves: 3, seed: 41 })
  const pLay = fbmPlan({ freq: 26, octaves: 2, seed: 67 })
  const pBind = fbmPlan({ freq: 46, octaves: 3, seed: 91 })

  const chipTone = (tn: number): number =>
    tn < 0.44
      ? 0.07 + tn * 0.15 // 0.070..0.136  basalt
      : 0.15 + (tn - 0.44) * 0.25 // 0.150..0.290  quartzite

  return cached(o.key ?? `asphalt:${size}:${wear}:${coarse}`, () =>
    bakeSurface(size, 0.3 * (size / 1024), 4, (u, v, t) => {
      chipAt(pCoarse, cells, u, v, _chipA)
      const dC = _chipA[0]
      const toneC = _chipA[1]
      chipAt(pFine, cellsF, u, v, _chipB)
      const dF = _chipB[0]
      const toneF = _chipB[1]

      const grit = fbmAt(pGrit, u, v)
      // Bitumen-rich vs stone-rich pockets: 9 cm scale, above the chip pitch.
      const bind = fbmAt(pBind, u, v)
      const lay = fbmAt(pLay, u, v * 0.09)

      const topC = smoothstep(0.94, 0.42, dC)
      const topF = smoothstep(0.97, 0.52, dF) * (1 - topC * 0.85)

      const matrix = 0.058 + bind * 0.03 + grit * 0.02

      let l = matrix
      let h = 0.06 + grit * 0.1 + bind * 0.08
      l = lerp(l, chipTone(toneF), topF)
      h = lerp(h, 0.4 + toneF * 0.14, topF)
      l = lerp(l, chipTone(toneC), topC)
      h = lerp(h, 0.66 + toneC * 0.26, topC)

      l *= 1 + wear * 0.3 * Math.max(topC, topF)
      l += (lay - 0.5) * 0.012

      const warm = clamp((l - 0.075) * 4.2, 0, 1)
      t.r = l * (0.98 + warm * 0.05)
      t.g = l
      t.b = l * (1.09 - warm * 0.09)

      t.h = clamp(h + (lay - 0.5) * 0.05, 0, 1)
      t.ao = 1 - (1 - Math.max(topC, topF * 0.7)) * 0.34
      t.rough = clamp(
        0.985 - topC * (0.14 + toneC * 0.2) - topF * 0.1 - wear * 0.05 * topC,
        0.52,
        1,
      )
      t.metal = 0
    }),
  )
}

interface CarbonFibreOptions {
  size?: number
  tows?: number
  tint?: number
  key?: string
}

export function carbonFibre(o: CarbonFibreOptions = {}): MaterialMaps {
  const { size = 512, tows = 12, tint = 0.0 } = o
  return cached(o.key ?? `carbon:${size}:${tows}:${tint}`, () =>
    bakeSurface(size, 1.1, 0.25, (u, v, t) => {
      const su = u * tows
      const sv = v * tows
      const cu = Math.floor(su)
      const cv = Math.floor(sv)
      const fu = su - cu
      const fv = sv - cv
      const over = ((cu + cv) & 2) === 0
      const along = over ? fv : fu
      const across = over ? fu : fv
      const bulge = Math.sin(Math.PI * clamp(across, 0, 1))
      const fil = fbm(over ? u : v, over ? v * 0.06 : u * 0.06, {
        freq: 220,
        octaves: 2,
        seed: 9,
      })
      const shade = 0.045 + bulge * 0.055 + fil * 0.03
      t.r = shade * (1 + tint * 0.8)
      t.g = shade
      t.b = shade * (1 + tint * 0.2 + 0.1)
      t.h = bulge * 0.8 + fil * 0.08 + (over ? 0.12 : 0)
      t.ao = 0.55 + bulge * 0.45
      t.rough = clamp(0.26 + (1 - bulge) * 0.26 + fil * 0.05, 0.15, 0.75)
      t.metal = 0.0
      void along
    }),
  )
}

interface RubberOptions {
  size?: number
  scuff?: number
  key?: string
}

export function rubber(o: RubberOptions = {}): MaterialMaps {
  const { size = 512, scuff = 0.3 } = o
  return cached(o.key ?? `rubber:${size}:${scuff}`, () =>
    bakeSurface(size, 1.0, 0.5, (u, v, t) => {
      const grain = fbm(u, v, { freq: 140, octaves: 3, seed: 31 })
      const blotch = fbm(u, v, { freq: 6, octaves: 4, seed: 57 })
      const flow = Math.abs(
        Math.sin((v + fbm(u, v, { freq: 8, seed: 3 }) * 0.1) * Math.PI * 60),
      )
      const l = 0.032 + grain * 0.022 + blotch * 0.018 + flow * 0.006
      t.r = l
      t.g = l * 0.99
      t.b = l * 1.02
      t.h = grain * 0.5 + flow * 0.2 + blotch * 0.3
      t.ao = 0.85 + grain * 0.15
      t.rough = clamp(0.86 - blotch * scuff * 0.35 + grain * 0.06, 0.35, 1)
      t.metal = 0
    }),
  )
}

export interface BrushedMetalOptions {
  size?: number
  roughBase?: number
  anisotropy?: number
  key?: string
}

export function brushedMetal(o: BrushedMetalOptions = {}): MaterialMaps {
  const { size = 512, roughBase = 0.28, anisotropy = 1 } = o
  return cached(o.key ?? `metal:${size}:${roughBase}:${anisotropy}`, () =>
    bakeSurface(size, 0.6, 0.3, (u, v, t) => {
      const streak = fbm(u, v * 0.02, { freq: 300, octaves: 3, seed: 13 })
      const macro = fbm(u, v, { freq: 5, octaves: 3, seed: 71 })
      const l = 0.62 + streak * 0.14 + macro * 0.06
      t.r = l
      t.g = l * 0.995
      t.b = l * 0.98
      t.h = streak * 0.6 + macro * 0.4
      t.ao = 1
      t.rough = clamp(
        roughBase + streak * 0.22 * anisotropy + macro * 0.08,
        0.05,
        0.9,
      )
      t.metal = 1
    }),
  )
}

interface ConcreteOptions {
  size?: number
  stain?: number
  key?: string
}

export function concrete(o: ConcreteOptions = {}): MaterialMaps {
  const { size = 512, stain = 0.5 } = o
  return cached(o.key ?? `concrete:${size}:${stain}`, () =>
    bakeSurface(size, 1.0, 2, (u, v, t) => {
      const pits = 1 - worley(u, v, 40, 19)
      const macro = fbm(u, v, { freq: 4, octaves: 5, seed: 61 })
      const grime = fbm(u * 0.5, v * 3, { freq: 6, octaves: 4, seed: 83 })
      let l = 0.46 + macro * 0.14 - pits * 0.16
      l = lerp(l, l * 0.72, stain * smoothstep(0.55, 0.95, grime))
      t.r = l * 1.01
      t.g = l
      t.b = l * 0.96
      t.h = macro * 0.5 - pits * 0.5 + 0.5
      t.ao = 1 - pits * 0.5
      t.rough = clamp(0.88 - macro * 0.1 + pits * 0.08, 0.5, 1)
      t.metal = 0
    }),
  )
}

interface GrassOptions {
  size?: number
  dry?: number
  key?: string
}

export function grass(o: GrassOptions = {}): MaterialMaps {
  const { size = 512, dry = 0.25 } = o
  return cached(o.key ?? `grass:${size}:${dry}`, () =>
    bakeSurface(size, 1.4, 3, (u, v, t) => {
      const blades = fbm(u, v, { freq: 190, octaves: 3, seed: 101 })
      const clump = fbm(u, v, { freq: 9, octaves: 4, seed: 113 })
      const macro = fbm(u, v, { freq: 2.5, octaves: 3, seed: 127 })
      const dryness = clamp(dry + macro * 0.5 - 0.2, 0, 1)
      const g = 0.2 + clump * 0.16 + blades * 0.1
      t.r = lerp(g * 0.42, g * 0.95, dryness)
      t.g = lerp(g * 1.05, g * 0.88, dryness * 0.5)
      t.b = lerp(g * 0.26, g * 0.42, dryness)
      t.h = blades * 0.6 + clump * 0.4
      t.ao = 0.7 + clump * 0.3
      t.rough = clamp(0.92 - clump * 0.08, 0.6, 1)
      t.metal = 0
    }),
  )
}

interface GravelOptions {
  size?: number
  key?: string
}

export function gravel(o: GravelOptions = {}): MaterialMaps {
  const { size = 512 } = o
  return cached(o.key ?? `gravel:${size}`, () =>
    bakeSurface(size, 2.6, 1.5, (u, v, t) => {
      const s1 = 1 - worley(u, v, 26, 5)
      const s2 = 1 - worley(u, v, 55, 17)
      const s3 = fbm(u, v, { freq: 150, octaves: 2, seed: 29 })
      const stone = clamp(s1 * 0.7 + s2 * 0.45, 0, 1)
      const l = 0.34 + stone * 0.24 + s3 * 0.06
      t.r = l * 1.06
      t.g = l
      t.b = l * 0.86
      t.h = stone * 0.85 + s3 * 0.15
      t.ao = 0.5 + stone * 0.5
      t.rough = clamp(0.9 - stone * 0.12, 0.6, 1)
      t.metal = 0
    }),
  )
}

interface PaintedLineOptions {
  size?: number
  colour?: RGB
  wear?: number
  edgeDirt?: number
  key?: string
}

/**
 * Painted track line — worn white paint over asphalt. 2 m tile, U ACROSS the
 * stripe (u = 0 and u = 1 are the two paint edges).
 *
 * Paint on open-textured asphalt never has a clean edge: the last 1–2 cm is a
 * broken fringe where the bead caught the tops of the chippings, and dirt
 * collects there. `edgeDirt` renders that fringe.
 */
export function paintedLine(o: PaintedLineOptions = {}): MaterialMaps {
  const {
    size = 256,
    colour = [0.92, 0.92, 0.9],
    wear = 0.35,
    edgeDirt = 1,
  } = o
  return cached(
    o.key ?? `line:${size}:${colour.join()}:${wear}:${edgeDirt}`,
    () =>
      bakeSurface(size, 0.8, 2, (u, v, t) => {
        const chip = fbm(u, v, { freq: 40, octaves: 4, seed: 137 })
        const grit = fbm(u, v, { freq: 200, octaves: 2, seed: 151 })
        const fray = fbm(u, v, { freq: 90, octaves: 3, seed: 163 })
        const worn = smoothstep(0.45, 0.8, chip) * wear
        const rim = smoothstep(0.4, 0.5, Math.abs(u - 0.5))
        const dirt = clamp(edgeDirt * rim * (0.45 + fray * 0.85), 0, 1)
        const l = (1 - worn * 0.65) * (0.94 + grit * 0.1)
        const asph = 0.115
        t.r = lerp(colour[0] * l, asph * 1.02, dirt)
        t.g = lerp(colour[1] * l, asph, dirt)
        t.b = lerp(colour[2] * l, asph * 1.06, dirt)
        t.h = (0.6 - worn * 0.4 + grit * 0.1) * (1 - dirt * 0.8)
        t.ao = 1 - worn * 0.2 - dirt * 0.25
        t.rough = clamp(0.55 + worn * 0.35 + grit * 0.08 + dirt * 0.3, 0.3, 1)
        t.metal = 0
      }),
  )
}

interface KerbStripeOptions {
  size?: number
  a?: RGB
  c?: RGB
  blocks?: number
  ribs?: number
  bands?: boolean
  ribCycles?: number
  key?: string
}

/**
 * Kerb surface. U runs ALONG the kerb, v across it. 4 m per tile.
 *
 * `bands: true` alternates the two colours every `4 / blocks` metres (sausage
 * kerbs). `bands: false` bakes a NEUTRAL cast-concrete surface and leaves the
 * red/white to vertex colour — the only way to get a hard paint edge, since a
 * texture band is mip-filtered into a 5 px gradient past ten metres.
 *
 * SERRATIONS: `ribCycles` transverse ribs per tile; 44 over 4 m = a 91 mm pitch
 * with ~12 mm of relief. The rib is a raised cosine (C1 everywhere) — a cusped
 * profile like `|sin(u·π·18)|^0.6` aliases into a diagonal lattice — and the
 * bake strength is the physical `H * size / (8 * worldSize)` for H = 20 mm.
 */
export function kerbStripe(o: KerbStripeOptions = {}): MaterialMaps {
  const {
    size = 512,
    a = [0.72, 0.1, 0.12],
    c = [0.9, 0.9, 0.88],
    blocks = 8,
    ribs = 1,
    bands = true,
    ribCycles = 44,
  } = o
  const key =
    o.key ??
    `kerb:${size}:${a.join()}:${c.join()}:${blocks}:${ribs}:${bands}:${ribCycles}`
  return cached(key, () =>
    bakeSurface(size, (0.02 * size) / (8 * 4), 4, (u, v, t) => {
      const band = Math.floor(u * blocks)
      const red = (band & 1) === 0
      const col: RGB = bands ? (red ? a : c) : [1, 1, 1]
      const grime = fbm(u, v, { freq: 12, octaves: 4, seed: 173 })
      // Grit frequency 46: 180 was a 2.8 px feature at 512 — pure Nyquist mush.
      const grit = fbm(u, v, { freq: 46, octaves: 3, seed: 191 })
      const rubberMark = smoothstep(
        0.55,
        0.95,
        fbm(u * 0.7, v, { freq: 7, octaves: 3, seed: 199 }),
      )
      const rib = ribs ? 0.5 - 0.5 * Math.cos(u * Math.PI * 2 * ribCycles) : 0.5
      // The casting's own arris: the outer 4 cm of the top face rolls off.
      const edge = smoothstep(0.0, 0.06, v) * smoothstep(0.0, 0.1, 1 - v)
      const base = bands ? 0.85 : 0.9
      let l = base + grit * 0.09 - grime * 0.16
      l *= lerp(1, 0.62, rubberMark * 0.8)
      t.r = col[0] * l
      t.g = col[1] * l
      t.b = col[2] * l
      t.h = rib * 0.62 * edge + edge * 0.26 + grit * 0.12
      t.ao = 0.72 + 0.28 * edge - rib * 0.1
      t.rough = clamp(0.62 + grime * 0.25 + rubberMark * 0.1, 0.35, 1)
      t.metal = 0
    }),
  )
}

interface FabricOptions {
  size?: number
  colour?: RGB
  key?: string
}

export function fabric(o: FabricOptions = {}): MaterialMaps {
  const { size = 256, colour = [0.8, 0.8, 0.82] } = o
  return cached(o.key ?? `fabric:${size}:${colour.join()}`, () =>
    bakeSurface(size, 0.9, 1, (u, v, t) => {
      const wu = Math.abs(Math.sin(u * Math.PI * 90))
      const wv = Math.abs(Math.sin(v * Math.PI * 90))
      const weave = (wu + wv) * 0.5
      const fuzz = fbm(u, v, { freq: 120, octaves: 2, seed: 211 })
      const l = 0.78 + weave * 0.2 + fuzz * 0.1
      t.r = colour[0] * l
      t.g = colour[1] * l
      t.b = colour[2] * l
      t.h = weave * 0.7 + fuzz * 0.3
      t.ao = 0.7 + weave * 0.3
      t.rough = clamp(0.9 - weave * 0.06, 0.6, 1)
      t.metal = 0
    }),
  )
}

interface CanvasTextureOptions {
  srgb?: boolean
  repeat?: boolean
  mips?: boolean
}

export function makeCanvas(w: number, h: number): Canvas2D {
  const c =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement('canvas'), { width: w, height: h })
  c.width = w
  c.height = h
  return c
}

function canvas2d(w: number, h: number): { c: Canvas2D; x: Ctx2D } {
  const c = makeCanvas(w, h)
  const x =
    typeof OffscreenCanvas !== 'undefined' && c instanceof OffscreenCanvas
      ? c.getContext('2d', { willReadFrequently: false })
      : (c as HTMLCanvasElement).getContext('2d', { willReadFrequently: false })
  if (!x) throw new Error('2D canvas context unavailable')
  return { c, x }
}

function canvasTexture(
  c: Canvas2D,
  { srgb = true, repeat = false, mips = true }: CanvasTextureOptions = {},
): THREE.CanvasTexture<Canvas2D> {
  const t = new THREE.CanvasTexture<Canvas2D>(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  t.generateMipmaps = mips
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = _anisotropy
  t.needsUpdate = true
  return t
}

export const CROWD_COLS = 8
export const CROWD_ROWS = 4

interface CrowdSpriteOptions {
  cell?: number
}

export function crowdSprite(
  o: CrowdSpriteOptions = {},
): THREE.CanvasTexture<Canvas2D> {
  const { cell = 64 } = o
  return cached(`crowd:${cell}`, () => {
    const W = cell * CROWD_COLS
    const H = cell * CROWD_ROWS
    const { c, x } = canvas2d(W, H)
    x.clearRect(0, 0, W, H)
    const rng = makeRng(hashSeed('crowd'))
    const shirts = [
      '#2b3140',
      '#2b3140',
      '#39404e',
      '#39404e',
      '#1b1f28',
      '#1b1f28',
      '#565f6d',
      '#565f6d',
      '#7b8494',
      '#9aa1ac',
      '#d8d5cd',
      '#d8d5cd',
      '#b9b4a8',
      '#8c8578',
      '#3a4f7a',
      '#3a4f7a',
      '#2f5d8c',
      '#6b7f9e',
      '#a33a35',
      '#a33a35',
      '#7d2a28',
      '#c25a4a',
      '#c9a63c',
      '#8a7b3a',
      '#3f7a52',
      '#2f5d43',
      '#8a4a2a',
      '#6d4a7a',
      '#2f7c8a',
      '#b06a8a',
    ]
    const skins = ['#f0c8a0', '#d8a074', '#a86b45', '#6b4326', '#f7d9bd']
    for (let r = 0; r < CROWD_ROWS; r++) {
      for (let cix = 0; cix < CROWD_COLS; cix++) {
        const ox = cix * cell
        const oy = r * cell
        const shirt = rng.pick(shirts)
        const skin = rng.pick(skins)
        const cx = ox + cell * 0.5
        const lean = rng.range(-0.06, 0.06) * cell
        const armsUp = rng() < 0.28
        x.fillStyle = shirt
        x.beginPath()
        x.moveTo(cx - cell * 0.2 + lean, oy + cell * 0.42)
        x.lineTo(cx + cell * 0.2 + lean, oy + cell * 0.42)
        x.lineTo(cx + cell * 0.26, oy + cell * 0.98)
        x.lineTo(cx - cell * 0.26, oy + cell * 0.98)
        x.closePath()
        x.fill()
        x.strokeStyle = shirt
        x.lineWidth = cell * 0.11
        x.lineCap = 'round'
        x.beginPath()
        if (armsUp) {
          x.moveTo(cx - cell * 0.18, oy + cell * 0.5)
          x.lineTo(cx - cell * 0.3, oy + cell * 0.18)
          x.moveTo(cx + cell * 0.18, oy + cell * 0.5)
          x.lineTo(cx + cell * 0.3, oy + cell * 0.18)
        } else {
          x.moveTo(cx - cell * 0.2, oy + cell * 0.48)
          x.lineTo(cx - cell * 0.3, oy + cell * 0.8)
          x.moveTo(cx + cell * 0.2, oy + cell * 0.48)
          x.lineTo(cx + cell * 0.3, oy + cell * 0.8)
        }
        x.stroke()
        x.fillStyle = skin
        x.beginPath()
        x.arc(cx + lean, oy + cell * 0.3, cell * 0.145, 0, Math.PI * 2)
        x.fill()
        x.fillStyle = rng() < 0.5 ? shirt : '#2a2f38'
        x.beginPath()
        x.arc(cx + lean, oy + cell * 0.28, cell * 0.15, Math.PI, Math.PI * 2)
        x.fill()
      }
    }
    return canvasTexture(c)
  })
}

export const COMPOUND_COLOURS = {
  soft: '#e10600',
  medium: '#f5d000',
  hard: '#efefef',
  inter: '#2fbf3f',
  wet: '#1d6fe0',
} as const
