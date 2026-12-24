/** Seeded randomness and periodic noise for seamless tiles. */
const MASTER_SEED = 0x5f1a17

/** Seeded generator returned by `makeRng` / `rngFor`. */
export interface Rng {
  (): number
  range(lo: number, hi: number): number
  int(lo: number, hi: number): number
  pick<T>(arr: readonly T[]): T
  sign(): number
  gauss(): number
}

/** Options accepted by the FBM helpers. */
export interface FbmOptions {
  freq?: number
  octaves?: number
  gain?: number
  lacunarity?: number
  seed?: number
}

/** mulberry32 — small, fast, good enough for asset generation. */
export function makeRng(seed: number = MASTER_SEED): Rng {
  let a = seed >>> 0
  const rng = (() => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }) as Rng
  rng.range = (lo, hi) => lo + (hi - lo) * rng()
  rng.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * rng())
  rng.pick = <T>(arr: readonly T[]): T =>
    arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))]
  rng.sign = () => (rng() < 0.5 ? -1 : 1)
  /** Box-Muller, unit variance. */
  rng.gauss = () => {
    const u = Math.max(1e-9, rng())
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng())
  }
  return rng
}

/** Stable string -> 32-bit seed, so `rngFor('kerb')` is repeatable. */
export function hashSeed(str: string, salt: number = MASTER_SEED): number {
  let h = salt >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** Convenience: a named, reproducible generator. */
export function rngFor(name: string): Rng {
  return makeRng(hashSeed(name))
}

const _latticeCache = new Map<string, Float32Array>()

/** Periodic value-noise lattice of `n` x `n` floats in [0,1). Cached per key. */
function lattice(n: number, seed: number): Float32Array {
  const key = `${n}:${seed}`
  let l = _latticeCache.get(key)
  if (l) return l
  const rng = makeRng(seed)
  l = new Float32Array(n * n)
  for (let i = 0; i < l.length; i++) l[i] = rng()
  _latticeCache.set(key, l)
  return l
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10)

/** Tiling value noise sampled at (x,y) in lattice space. */
export function valueNoise(
  l: Float32Array,
  n: number,
  x: number,
  y: number,
): number {
  const xi = Math.floor(x),
    yi = Math.floor(y)
  const xf = x - xi,
    yf = y - yi
  const x0 = ((xi % n) + n) % n,
    y0 = ((yi % n) + n) % n
  const x1 = (x0 + 1) % n,
    y1 = (y0 + 1) % n
  const u = fade(xf),
    v = fade(yf)
  const a = l[y0 * n + x0],
    b = l[y0 * n + x1]
  const c = l[y1 * n + x0],
    d = l[y1 * n + x1]
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v
}

/**
 * Tiling fractal noise in [0,1]. `freq` is cycles across the unit square, so the
 * result tiles seamlessly when sampled over u,v in [0,1).
 *
 * Named apart from the plain `fbm` in `lib/math`: the two produce
 * different noise for the same arguments.
 */
export function seamlessFbm(
  x: number,
  y: number,
  {
    freq = 8,
    octaves = 5,
    gain = 0.5,
    lacunarity = 2,
    seed = 1,
  }: FbmOptions = {},
): number {
  let sum = 0,
    amp = 1,
    norm = 0,
    f = freq
  for (let o = 0; o < octaves; o++) {
    const n = Math.max(2, Math.round(f))
    sum += amp * valueNoise(lattice(n, seed + o * 7919), n, x * n, y * n)
    norm += amp
    amp *= gain
    f *= lacunarity
  }
  return sum / norm
}

/** Returns a `seamlessFbm` sampler with its octave plan resolved once. */
export function createFbm(
  options: FbmOptions = {},
): (x: number, y: number) => number {
  const {
    freq = 8,
    octaves = 5,
    gain = 0.5,
    lacunarity = 2,
    seed = 1,
  } = options
  const ls: Float32Array[] = []
  const ns: number[] = []
  const amps: number[] = []
  let amp = 1
  let norm = 0
  let f = freq
  for (let o = 0; o < octaves; o++) {
    const n = Math.max(2, Math.round(f))
    ns.push(n)
    ls.push(lattice(n, seed + o * 7919))
    amps.push(amp)
    norm += amp
    amp *= gain
    f *= lacunarity
  }
  const count = ns.length
  return (x, y) => {
    let sum = 0
    for (let o = 0; o < count; o++) {
      const n = ns[o]
      sum += amps[o] * valueNoise(ls[o], n, x * n, y * n)
    }
    return sum / norm
  }
}

/** Ridged variant — good for cracks, rock, cloud edges. */
export function ridged(x: number, y: number, opts: FbmOptions = {}): number {
  const n = seamlessFbm(x, y, opts)
  return 1 - Math.abs(n * 2 - 1)
}

function worleyPoints(cells: number, seed: number): Float32Array {
  const key = `w:${cells}:${seed}`
  let pts = _latticeCache.get(key)
  if (!pts) {
    const rng = makeRng(seed)
    pts = new Float32Array(cells * cells * 2)
    for (let i = 0; i < pts.length; i++) pts[i] = rng()
    _latticeCache.set(key, pts)
  }
  return pts
}

function worleyAt(
  pts: Float32Array,
  cells: number,
  x: number,
  y: number,
): number {
  const cx = Math.floor(x * cells)
  const cy = Math.floor(y * cells)
  const wcx = ((cx % cells) + cells) % cells
  const wcy = ((cy % cells) + cells) % cells
  let best = 1e9
  for (let dy = -1; dy <= 1; dy++) {
    let gy = wcy + dy
    if (gy < 0) gy += cells
    else if (gy === cells) gy = 0
    for (let dx = -1; dx <= 1; dx++) {
      let gx = wcx + dx
      if (gx < 0) gx += cells
      else if (gx === cells) gx = 0
      const i = (gy * cells + gx) * 2
      const px = (cx + dx + pts[i]) / cells
      const py = (cy + dy + pts[i + 1]) / cells
      const d = (px - x) * (px - x) + (py - y) * (py - y)
      if (d < best) best = d
    }
  }
  return Math.min(1, Math.sqrt(best) * cells)
}

/** Returns a `worley` sampler with its feature points resolved once. */
export function createWorley(
  cells = 8,
  seed = 3,
): (x: number, y: number) => number {
  const pts = worleyPoints(cells, seed)
  return (x, y) => worleyAt(pts, cells, x, y)
}

/**
 * Tiling Worley / cellular noise. Returns distance to the nearest feature point
 * normalised to roughly [0,1]. Used for gravel, chipping, puddles.
 */
export function worley(
  x: number,
  y: number,
  cells: number = 8,
  seed: number = 3,
): number {
  return worleyAt(worleyPoints(cells, seed), cells, x, y)
}
