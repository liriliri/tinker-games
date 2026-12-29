import { appendSurround } from './surroundTopology'
// Share the hill profile with the height sampler and align tiles to its turns.
export const SURROUND_STEPS = 16
export const RIDGE_FOOT = 4
export const RIDGE_CREST = 10

export interface GridRegion {
  left: number
  right: number
  top: number
  bottom: number
}

// Split along the longer world axis so uneven sample spacing doesn't stretch faces.
export function terrainTopology(
  x: number[],
  z: number[],
  region: GridRegion,
  heights: Float32Array,
  distances: Float64Array,
  protectedDistance: number,
  reserved: Uint8Array,
) {
  const nx = x.length
  const corners = new Uint8Array(heights.length)
  const tiles: (GridRegion & { detailed?: boolean })[] = []
  const indices: number[] = []

  function canMerge(l: number, r: number, t: number, b: number) {
    const a = t * nx + l
    const base = heights[a]
    const sx = (heights[t * nx + r] - base) / (x[r] - x[l])
    const sz = (heights[b * nx + l] - base) / (z[b] - z[t])
    // The residual range bounds interpolation error for any triangulation
    // of these samples, including extra vertices along shared edges.
    let plot = false
    let low = 0,
      high = 0
    for (let j = t; j <= b; j++) {
      const row = base + sz * (z[j] - z[t])
      for (let i = l; i <= r; i++) {
        const k = j * nx + i
        if (reserved[k]) plot = true
        if (distances[k] < protectedDistance) return false
        const residual = heights[k] - row - sx * (x[i] - x[l])
        low = Math.min(low, residual)
        high = Math.max(high, residual)
        if (high - low > 0.75) return false
      }
    }
    return !plot || high - low < 0.001
  }

  function split(left: number, right: number, top: number, bottom: number) {
    const w = x[right] - x[left],
      h = z[bottom] - z[top]
    const cols = right - left,
      rows = bottom - top
    if (
      cols > 1 &&
      rows > 1 &&
      Math.max(w, h) <= 144 &&
      canMerge(left, right, top, bottom)
    ) {
      tiles.push({ left, right, top, bottom })
      corners[top * nx + left] =
        corners[top * nx + right] =
        corners[bottom * nx + left] =
        corners[bottom * nx + right] =
          1
    } else if (cols <= 2 && rows <= 2) {
      tiles.push({ left, right, top, bottom, detailed: true })
      for (let j = top; j <= bottom; j++)
        corners.fill(1, j * nx + left, j * nx + right + 1)
    } else if (cols > 2 && (rows <= 2 || w >= h)) {
      const mid = (left + right) >> 1
      split(left, mid, top, bottom)
      split(mid, right, top, bottom)
    } else {
      const mid = (top + bottom) >> 1
      split(left, right, top, mid)
      split(left, right, mid, bottom)
    }
  }

  const { left, right, top, bottom } = region
  split(left, right, top, bottom)
  const surround: number[] = []
  appendSurround(
    surround,
    x,
    z,
    region,
    heights,
    reserved,
    corners,
    SURROUND_STEPS,
  )
  const edge: number[] = []
  for (let n = 0; n < tiles.length; n++) {
    const { left: l, right: r, top: t, bottom: b } = tiles[n]
    const center = ((t + b) >> 1) * nx + ((l + r) >> 1)
    if (tiles[n].detailed) {
      // Preserve the regular cell order expected by createTerrainLod.
      for (let j = t; j < b; j++)
        for (let i = l; i < r; i++) {
          const a = j * nx + i
          indices.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1)
        }
      continue
    }
    edge.length = 0
    for (let j = t; j < b; j++) if (corners[j * nx + l]) edge.push(j * nx + l)
    for (let i = l; i < r; i++) if (corners[b * nx + i]) edge.push(b * nx + i)
    for (let j = b; j > t; j--) if (corners[j * nx + r]) edge.push(j * nx + r)
    for (let i = r; i > l; i--) if (corners[t * nx + i]) edge.push(t * nx + i)
    if (edge.length === 4) {
      const [a, d, c, b] = edge
      indices.push(a, d, b, b, d, c)
    } else {
      for (let i = 0; i < edge.length; i++)
        indices.push(center, edge[i], edge[(i + 1) % edge.length])
    }
  }
  const terrainIndexCount = indices.length
  for (const k of surround) indices.push(k)
  return { indices, terrainIndexCount }
}
