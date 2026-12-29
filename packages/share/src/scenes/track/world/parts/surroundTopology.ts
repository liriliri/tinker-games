import type { GridRegion } from './terrainTopology'

// Four cells bridge the flat border. The remaining sixteen are the hill samples.
const BORDER = 4
const ROOT = 4

function sampleAxis(axis: number[], start: number, end: number, hills: number) {
  const last = axis.length - 1
  const samples = Array.from({ length: hills + 1 }, (_, i) => i)
  function span(a: number, b: number, count: number) {
    let i = a
    for (let j = 1; j < count; j++) {
      const target = axis[a] + ((axis[b] - axis[a]) * j) / count
      i++
      while (i < b - (count - j) && (axis[i] + axis[i + 1]) / 2 < target) i++
      samples.push(i)
    }
    samples.push(b)
  }
  span(hills, start, BORDER)
  const pitch = (axis[hills] - axis[0]) / hills
  const roots = Math.max(
    1,
    Math.round((axis[end] - axis[start]) / (ROOT * pitch)),
  )
  span(start, end, roots * ROOT)
  span(end, last - hills, BORDER)
  for (let i = last - hills + 1; i <= last; i++) samples.push(i)
  return samples
}

export function appendSurround(
  indices: number[],
  x: number[],
  z: number[],
  region: GridRegion,
  heights: Float32Array,
  reserved: Uint8Array,
  corners: Uint8Array,
  hills: number,
) {
  const nx = x.length
  const xs = sampleAxis(x, region.left, region.right, hills)
  const zs = sampleAxis(z, region.top, region.bottom, hills)
  const width = xs.length - 1,
    height = zs.length - 1
  const rim = hills + BORDER
  const levels = new Uint8Array(width * height)
  const vertex = (i: number, j: number) => zs[j] * nx + xs[i]
  const leaves: { i: number; j: number; size: number }[] = []

  // Each root covers roughly 200 m. Keep a fine collar for the main grid.
  function refine(i: number, j: number, size: number) {
    if (size === 1) return false
    const gap = Math.max(
      rim - i - size,
      i - width + rim,
      rim - j - size,
      j - height + rim,
    )
    if (gap < 1 || (size === ROOT && gap < 6)) return true
    const l = xs[i],
      r = xs[i + size],
      t = zs[j],
      b = zs[j + size]
    const base = heights[t * nx + l]
    const dx = (heights[t * nx + r] - base) / (x[r] - x[l])
    const dz = (heights[b * nx + l] - base) / (z[b] - z[t])
    let low = 0,
      high = 0,
      plot = false
    for (let row = t; row <= b; row++)
      for (let col = l; col <= r; col++) {
        const k = row * nx + col
        const error =
          heights[k] - base - dx * (x[col] - x[l]) - dz * (z[row] - z[t])
        low = Math.min(low, error)
        high = Math.max(high, error)
        if (reserved[k]) plot = true
      }
    return high - low > (plot ? 0.001 : 1.5 + gap * 0.75)
  }

  function addLeaf(i: number, j: number, size: number) {
    leaves.push({ i, j, size })
    for (let row = j; row < j + size; row++)
      levels.fill(size, row * width + i, row * width + i + size)
  }

  function visit(i: number, j: number, size: number) {
    if (refine(i, j, size)) {
      const half = size / 2
      for (const row of [j, j + half])
        for (const col of [i, i + half]) visit(col, row, half)
      return
    }
    addLeaf(i, j, size)
  }
  for (let j = 0; j < height; j += ROOT)
    for (let i = 0; i < width; i += ROOT) {
      if (i < rim || i >= width - rim || j < rim || j >= height - rim)
        visit(i, j, ROOT)
    }

  // With three levels the only possible imbalance is a root next to a unit leaf.
  for (let n = leaves.length - 1; n >= 0; n--) {
    const { i, j, size } = leaves[n]
    if (size !== ROOT) continue
    for (let k = 0; k < size; k++) {
      const row = (j + k) * width
      if (
        (i > 0 && levels[row + i - 1] === 1) ||
        (i + size < width && levels[row + i + size] === 1) ||
        levels[(j - 1) * width + i + k] === 1 ||
        levels[(j + size) * width + i + k] === 1
      ) {
        leaves[n] = leaves[leaves.length - 1]
        leaves.pop()
        // Balancing must not introduce new unit leaves.
        for (const v of [j, j + 2])
          for (const u of [i, i + 2]) {
            addLeaf(u, v, 2)
          }
        break
      }
    }
  }
  function pin(a: number, b: number, step: number) {
    for (let k = a + step; k < b; k += step) {
      if (
        reserved[k] &&
        (heights[k] !== heights[a] || heights[k] !== heights[b])
      )
        corners[k] = 1
    }
  }
  for (const { i, j, size: s } of leaves) {
    corners[vertex(i, j)] =
      corners[vertex(i + s, j)] =
      corners[vertex(i, j + s)] =
      corners[vertex(i + s, j + s)] =
        1
    // Keep graded samples where the original grid runs across a hillside.
    if (s !== 1) continue
    const l = xs[i],
      r = xs[i + 1],
      t = zs[j],
      b = zs[j + 1]
    if (b === t + 1) {
      pin(t * nx + l, t * nx + r, 1)
      pin(b * nx + l, b * nx + r, 1)
    }
    if (r === l + 1) {
      pin(t * nx + l, b * nx + l, nx)
      pin(t * nx + r, b * nx + r, nx)
    }
  }

  // Fixed templates for a half-quad with zero, one or two subdivided sides.
  function halfQuad(a: number, b: number, c: number, ab: number, bc: number) {
    if (ab >= 0 && bc >= 0) indices.push(ab, b, bc, a, ab, bc, a, bc, c)
    else if (ab >= 0) indices.push(a, ab, c, ab, b, c)
    else if (bc >= 0) indices.push(a, b, bc, a, bc, c)
    else indices.push(a, b, c)
  }

  for (const { i, j, size: s } of leaves) {
    const l = xs[i],
      r = xs[i + s],
      t = zs[j],
      b = zs[j + s]
    const a = t * nx + l,
      d = b * nx + l,
      c = b * nx + r,
      q = t * nx + r
    if (s === 1) {
      const horizontal = b === t + 1 || b === region.top || t === region.bottom
      const vertical = r === l + 1 || r === region.left || l === region.right
      if (horizontal || vertical) {
        stitch(a, horizontal ? q : d, horizontal ? d : q, horizontal)
        continue
      }
    }
    const mid = (u: number, v: number) => {
      if (s === 1) return -1
      const k = vertex(u, v)
      return corners[k] ? k : -1
    }
    const h = s / 2
    halfQuad(q, a, d, mid(i + h, j), mid(i, j + h))
    halfQuad(d, c, q, mid(i + h, j + s), mid(i + s, j + h))
  }

  // Only the main grid seam and pinned plot edges have irregular spacing.
  // Advance the edge that produces the shorter diagonal.
  function stitch(
    start: number,
    end: number,
    other: number,
    horizontal: boolean,
  ) {
    const step = horizontal ? 1 : nx,
      offset = other - start
    const value = (k: number) =>
      horizontal ? x[k % nx] : z[Math.floor(k / nx)]
    let a = start,
      d = other
    let nextA = a + step,
      nextD = d + step
    while (a < end || d < end + offset) {
      while (nextA < end && !corners[nextA]) nextA += step
      while (nextD < end + offset && !corners[nextD]) nextD += step
      const advanceA =
        d === end + offset ||
        (a < end &&
          Math.abs(value(nextA) - value(d)) <=
            Math.abs(value(nextD) - value(a)))
      indices.push(
        horizontal ? a : d,
        horizontal ? d : a,
        advanceA ? nextA : nextD,
      )
      if (advanceA) {
        a = nextA
        nextA += step
      } else {
        d = nextD
        nextD += step
      }
    }
  }
}
