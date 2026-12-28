/**
 * Maths shared by the model builders and the games.
 *
 * `hash2` / `fbm` are the plain value-noise pair: cheap, seeded by
 * position, and periodic when `period` is set. `lib/textures/noise.ts` provides a
 * second, lattice-based noise set for surfaces that must tile over u,v in
 * [0,1) — that one is NOT interchangeable with `fbm` here.
 */

/** Clamps `v` into [lo, hi]. */
export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** Linear interpolation from `a` to `b`. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** The smoothstep ramp: 0 below edge0, 1 above edge1. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Deterministic 2D hash in [0, 1). */
export function hash2(x: number, y: number, seed: number) {
  let n =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(seed | 0, 1274126177)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

/** Value noise; set `period` for seamless tiling. */
function valueNoise(x: number, y: number, seed: number, period = 0) {
  const wrap = (v: number) => {
    if (!period) return v
    return ((v % period) + period) % period
  }
  const x0 = wrap(Math.floor(x))
  const y0 = wrap(Math.floor(y))
  const x1 = wrap(x0 + 1)
  const y1 = wrap(y0 + 1)
  const fx = x - Math.floor(x)
  const fy = y - Math.floor(y)
  const u = fx * fx * (3 - 2 * fx)
  const v = fy * fy * (3 - 2 * fy)
  const a = hash2(x0, y0, seed)
  const b = hash2(x1, y0, seed)
  const c = hash2(x0, y1, seed)
  const d = hash2(x1, y1, seed)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

/**
 * Fractal value noise in [0, 1]. Set `period` to tile seamlessly; the
 * period doubles with every octave, so it must be a power of two.
 */
export function fbm(
  x: number,
  y: number,
  seed: number,
  octaves = 4,
  period = 0,
) {
  let amp = 0.5
  let sum = 0
  let norm = 0
  let px = x
  let py = y
  let per = period
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoise(px, py, seed + i * 17, per)
    norm += amp
    px *= 2
    py *= 2
    per *= 2
    amp *= 0.5
  }
  return sum / norm
}

/** Circular 1-D box blur; Float32 stays single precision, Float64 stays double precision. */
export function smoothLoop(
  arr: Float32Array,
  radius: number,
  passes?: number,
): Float32Array
export function smoothLoop(
  arr: Float64Array,
  radius: number,
  passes?: number,
): Float64Array
export function smoothLoop(
  arr: Float32Array | Float64Array,
  radius: number,
  passes = 1,
): Float32Array | Float64Array {
  const n = arr.length
  const wide = arr instanceof Float64Array
  const width = radius * 2 + 1
  const inv = 1 / width
  let src = arr
  for (let p = 0; p < passes; p++) {
    const out = wide ? new Float64Array(n) : new Float32Array(n)
    let acc = 0
    for (let k = -radius; k <= radius; k++) acc += src[((k % n) + n) % n]
    for (let i = 0; i < n; i++) {
      out[i] = wide ? acc / width : acc * inv
      acc += src[(i + radius + 1) % n] - src[(((i - radius) % n) + n) % n]
    }
    src = out
  }
  return src
}
