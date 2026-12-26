import * as THREE from 'three'

/** Plateau height of the sand island the arena sits on. */
export const ISLAND_TOP_Y = 0.42
/** Seabed depth under open water. */
const SEABED_Y = -0.45
/** Mean water height (between island top and seabed). */
export const WATER_Y = 0.0
/** How far the beach slopes out past the steel quay. */
export const BEACH_WIDTH = 5.4
/** Corner fillet on the sand island — keeps a clear quad with soft arcs. */
export const ISLAND_CORNER_R = 2.35

/** Shoreline wobble — keeps the quad, breaks the perfect outline. */
function edgeWarp(x: number, z: number): number {
  return (
    Math.sin(x * 0.62 + z * 0.41) * 0.38 +
    Math.sin(x * 1.28 - z * 0.92) * 0.24 +
    Math.sin(x * 2.15 + z * 1.65) * 0.14 +
    Math.sin(x * 3.4 - z * 2.8) * 0.08
  )
}

/**
 * Distance whose iso-contours are axis-aligned squares with circular fillets,
 * then lightly warped so the beach edge reads irregular.
 */
export function islandDist(x: number, z: number, quayHalf: number): number {
  const ax = Math.abs(x)
  const az = Math.abs(z)
  const r = Math.min(ISLAND_CORNER_R, quayHalf * 0.45)
  const inner = quayHalf - r
  let d: number
  if (ax > inner && az > inner) {
    d = inner + Math.hypot(ax - inner, az - inner)
  } else {
    d = Math.max(ax, az)
  }
  return d - edgeWarp(x, z)
}

/** Smooth beach falloff from the quay into the seabed. */
export function islandHeight(x: number, z: number, quayHalf: number): number {
  const d = islandDist(x, z, quayHalf)
  const n =
    Math.sin(x * 0.55 + z * 0.31) * 0.016 +
    Math.sin(x * 1.1 - z * 0.85) * 0.01 +
    Math.sin(x * 2.3 + z * 1.6) * 0.006
  if (d <= quayHalf) return ISLAND_TOP_Y + n * 0.01
  if (d >= quayHalf + BEACH_WIDTH) return SEABED_Y
  const t = (d - quayHalf) / BEACH_WIDTH
  // Smootherstep — longer ease through the waterline, less of a cliff.
  const s = t * t * t * (t * (t * 6 - 15) + 10)
  return THREE.MathUtils.lerp(ISLAND_TOP_Y, SEABED_Y, s) + n * (1 - s) * 0.28
}

/** Chebyshev distance where the beach crosses the waterline. */
export function shoreDistance(quayHalf: number): number {
  let lo = quayHalf
  let hi = quayHalf + BEACH_WIDTH
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2
    const h = islandHeight(mid, 0, quayHalf)
    if (h > WATER_Y) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}
