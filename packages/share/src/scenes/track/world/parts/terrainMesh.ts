/** Main terrain grid mesh and woodland floor shading. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { seamlessFbm } from 'tinker-share/lib/textures/noise'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { turfGrade } from 'tinker-share/shaders/surfaces/turfGrade'
import { CARVE_DEPTH } from '../environment/common'
import { geometryWithIndex, ribbonGeometry, stripGeometry } from '../geometry'
import type { Environment } from '../environment'
import {
  TURF_ALBEDO_TRIM,
  FAR_TERRAIN_REACH,
  _siteProbe,
  matteTurf,
  blendSurroundTurf,
  turfMaps,
} from './terrainShared'

export interface TerrainGrid {
  mesh: THREE.Mesh
  surround: THREE.Mesh
  x: number[]
  z: number[]
}

export function terrainCell(axis: number[], value: number): number {
  let lo = 0
  let hi = axis.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1
    if (axis[mid] <= value) lo = mid
    else hi = mid
  }
  return lo
}

export function shadeWoodlandFloor(
  grid: TerrainGrid,
  trees: readonly THREE.Matrix4[],
  bushes: readonly THREE.Matrix4[],
  autumn: boolean,
) {
  const { x, z, mesh } = grid
  const colour = mesh.geometry.getAttribute('color')
  const cover = new Float32Array(colour.count)
  for (const plants of [trees, bushes]) {
    const tree = plants === trees
    for (const { elements: m } of plants) {
      const px = m[12]
      const pz = m[14]
      const width = Math.hypot(m[0], m[2])
      const radius = (tree ? 9 : 7) + (tree ? 3.5 : 2) * width
      const r2 = radius * radius
      const left = terrainCell(x, px - radius)
      const right = terrainCell(x, px + radius) + 1
      const near = terrainCell(z, pz - radius)
      const far = terrainCell(z, pz + radius) + 1
      for (let row = near; row <= far; row++) {
        const dz2 = (z[row] - pz) ** 2
        for (let col = left; col <= right; col++) {
          const falloff = 1 - ((x[col] - px) ** 2 + dz2) / r2
          if (falloff <= 0) continue
          const i = row * x.length + col
          const shade = (tree ? 0.7 : 0.48) * falloff * falloff
          cover[i] += (1 - cover[i]) * shade
        }
      }
    }
  }
  for (let i = 0; i < cover.length; i++) {
    const shade = cover[i]
    if (!shade) continue
    colour.setXYZ(
      i,
      colour.getX(i) * (1 - (autumn ? 0.15 : 0.22) * shade),
      colour.getY(i) * (1 - 0.42 * shade),
      colour.getZ(i) * (1 - 0.36 * shade),
    )
  }
  colour.needsUpdate = true
}

export function sampleTerrainHeight(
  grid: TerrainGrid,
  x: number,
  z: number,
): number {
  const i = terrainCell(grid.x, x)
  const j = terrainCell(grid.z, z)
  const u = clamp((x - grid.x[i]) / (grid.x[i + 1] - grid.x[i]), 0, 1)
  const v = clamp((z - grid.z[j]) / (grid.z[j + 1] - grid.z[j]), 0, 1)
  const stride = grid.x.length
  const a = j * stride + i
  const positions = grid.mesh.geometry.getAttribute('position')
  const right = positions.getY(a + 1)
  const back = positions.getY(a + stride)
  return u + v <= 1
    ? positions.getY(a) * (1 - u - v) + right * u + back * v
    : positions.getY(a + stride + 1) * (u + v - 1) +
        right * (1 - v) +
        back * (1 - u)
}

const FLAT_BORDER = 160
const TERRAIN_TRANSITION_END = 240

interface GridRegion {
  left: number
  right: number
  top: number
  bottom: number
}

function appendGridRegion(
  indices: number[],
  nx: number,
  region: GridRegion,
): void {
  for (let j = region.top; j < region.bottom; j++) {
    for (let i = region.left; i < region.right; i++) {
      const k = j * nx + i
      indices.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1)
    }
  }
}

function appendFlatBorder(
  indices: number[],
  nx: number,
  nz: number,
  { left, right, top, bottom }: GridRegion,
): void {
  const upperLeft = top * nx + left
  const upperRight = top * nx + right
  const lowerLeft = bottom * nx + left
  const lowerRight = bottom * nx + right
  const outerBottom = (nz - 1) * nx
  // Pair each inner edge with the matching span on the outside.
  // Adjacent strips share the diagonal at each corner.
  const strips = [
    {
      outerCorner: 0,
      nextCorner: nx - 1,
      outer: left,
      inner: upperLeft,
      step: 1,
      count: right - left,
    },
    {
      outerCorner: nx - 1,
      nextCorner: outerBottom + nx - 1,
      outer: top * nx + nx - 1,
      inner: upperRight,
      step: nx,
      count: bottom - top,
    },
    {
      outerCorner: outerBottom + nx - 1,
      nextCorner: outerBottom,
      outer: outerBottom + right,
      inner: lowerRight,
      step: -1,
      count: right - left,
    },
    {
      outerCorner: outerBottom,
      nextCorner: 0,
      outer: bottom * nx,
      inner: lowerLeft,
      step: -nx,
      count: bottom - top,
    },
  ]
  for (const { outerCorner, nextCorner, outer, inner, step, count } of strips) {
    indices.push(outerCorner, inner, outer)
    for (let i = 0; i < count; i++) {
      const a = outer + i * step
      const b = inner + i * step
      indices.push(a, b, a + step, a + step, b, b + step)
    }
    indices.push(outer + count * step, inner + count * step, nextCorner)
  }
}

function buildSurroundHills(
  bounds: Environment['bounds'],
  level: number,
  material: THREE.Material,
): THREE.Mesh {
  const { minX, maxX, minZ, maxZ } = bounds
  const corners = [
    [minX, minZ],
    [maxX, minZ],
    [maxX, maxZ],
    [minX, maxZ],
  ]
  const guide: { x: number; z: number; angle: number }[] = []
  for (let side = 0; side < corners.length; side++) {
    const [x, z] = corners[side]
    const [nextX, nextZ] = corners[(side + 1) % 4]
    const startAngle = Math.PI + (side * Math.PI) / 2
    const cornerSteps = 4
    for (let i = 0; i < cornerSteps; i++) {
      guide.push({
        x,
        z,
        angle: startAngle + ((i / cornerSteps) * Math.PI) / 2,
      })
    }
    const sideSteps = Math.ceil(Math.hypot(nextX - x, nextZ - z) / 220)
    const angle = startAngle + Math.PI / 2
    for (let i = 0; i < sideSteps; i++) {
      const t = i / sideSteps
      guide.push({ x: lerp(x, nextX, t), z: lerp(z, nextZ, t), angle })
    }
  }
  const contours = [
    [0.32, 0],
    [0.49, 0.5],
    [0.65, 1],
    [0.91, 0],
  ]
  const positions: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  const perimeter = guide.length
  for (const [reach, grade] of contours) {
    for (let column = 0; column < perimeter; column++) {
      const { x, z, angle } = guide[column]
      const phase = (column / perimeter) * Math.PI * 2
      const rise = 20 + 6 * Math.sin(3 * phase + 0.8) + 4 * Math.sin(7 * phase)
      const offset =
        FAR_TERRAIN_REACH * reach + 26 * Math.sin(5 * phase + reach)
      const px = x + Math.cos(angle) * offset
      const pz = z + Math.sin(angle) * offset
      positions.push(px, level - 0.15 + grade * rise, pz)
      uv.push(px / 3, pz / 3)
    }
  }
  for (let row = 0; row < contours.length - 1; row++) {
    for (let i = 0; i < perimeter; i++) {
      const a = row * perimeter + i
      const b = row * perimeter + ((i + 1) % perimeter)
      indices.push(a, b, a + perimeter, b, b + perimeter, a + perimeter)
    }
  }
  const mesh = new THREE.Mesh(stripGeometry(positions, uv, indices), material)
  mesh.name = 'TerrainSurroundHills'
  return mesh
}

// Coarse tiles share their corners with other coarse tiles and retain every
// edge vertex wherever they meet the regular grid.
function appendAdaptiveIndices(
  indices: number[],
  nx: number,
  region: GridRegion,
  heights: Float32Array,
  distances: Float64Array,
  minDistance: number,
): void {
  const size = 24
  const cols = Math.ceil((region.right - region.left) / size)
  const rows = Math.ceil((region.bottom - region.top) / size)
  const coarse = new Uint8Array(cols * rows)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = region.left + col * size
      const z = region.top + row * size
      if (x + size > region.right || z + size > region.bottom) continue
      let min = Infinity
      let max = -Infinity
      let distance = Infinity
      for (let j = z; j <= z + size; j++) {
        for (let i = x; i <= x + size; i++) {
          const k = j * nx + i
          min = Math.min(min, heights[k])
          max = Math.max(max, heights[k])
          distance = Math.min(distance, distances[k])
        }
      }
      if (distance > minDistance && max - min <= 24)
        coarse[row * cols + col] = 1
    }
  }

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = region.left + col * size
      const z = region.top + row * size
      const tile = row * cols + col
      const a = z * nx + x
      if (!coarse[tile]) {
        appendGridRegion(indices, nx, {
          left: x,
          right: Math.min(x + size, region.right),
          top: z,
          bottom: Math.min(z + size, region.bottom),
        })
        continue
      }

      const center = a + (size / 2) * (nx + 1)
      const edges: [number, number, boolean][] = [
        [a, nx, col > 0 && coarse[tile - 1] === 1],
        [a + size * nx, 1, row < rows - 1 && coarse[tile + cols] === 1],
        [a + size * (nx + 1), -nx, col < cols - 1 && coarse[tile + 1] === 1],
        [a + size, -1, row > 0 && coarse[tile - cols] === 1],
      ]
      for (const [start, stride, neighborCoarse] of edges) {
        const step = neighborCoarse ? size : 1
        for (let i = 0; i < size; i += step) {
          indices.push(center, start + i * stride, start + (i + step) * stride)
        }
      }
    }
  }
}

export const terrainMeshPart = {
  _buildTerrain(this: Environment): TerrainGrid {
    const heightStart = performance.now()
    const b = this.bounds
    const { minX, maxX, minZ, maxZ } = this.trackBox
    const ax = this._axis(b.minX, b.maxX, minX, maxX)
    const az = this._axis(b.minZ, b.maxZ, minZ, maxZ)
    const nx = ax.length,
      nz = az.length
    const pos = new Float32Array(nx * nz * 3)
    const uv = new Float32Array(nx * nz * 2)
    const col = new Float32Array(nx * nz * 3)
    const idx: number[] = []

    const c = this.circuit
    const n = c.samples.length
    const flatHeight =
      c.samples.reduce((sum, sample) => sum + sample.position.y, 0) / n +
      (c.siteDepression ?? 0)
    const region: GridRegion = {
      left: terrainCell(ax, b.minX + FLAT_BORDER),
      right: terrainCell(ax, b.maxX - FLAT_BORDER) + 1,
      top: terrainCell(az, b.minZ + FLAT_BORDER),
      bottom: terrainCell(az, b.maxZ - FLAT_BORDER) + 1,
    }
    const capRadius = c.halfWidth + 1.15 + 22
    const capCell = 30
    const capGrid = new Map<string, number[]>()
    for (let k = 0; k < n; k++) {
      const p = c.samples[k].position
      const key = `${Math.floor(p.x / capCell)},${Math.floor(p.z / capCell)}`
      let bucket = capGrid.get(key)
      if (!bucket) capGrid.set(key, (bucket = []))
      bucket.push(k)
    }
    const capSkipArc = Math.ceil(45 / c.step)
    const capReach = Math.ceil(capRadius / capCell)
    const capToLowerTrack = (
      x: number,
      z: number,
      h: number,
      nearIdx: number,
      absLateral: number,
      barrierWidth: number,
    ): number => {
      // Never pull terrain out from underneath the track's own barrier shelf.
      if (absLateral <= barrierWidth + 2.0) return h
      const cx = Math.floor(x / capCell)
      const cz = Math.floor(z / capCell)
      let out = h
      for (let gx = cx - capReach; gx <= cx + capReach; gx++) {
        for (let gz = cz - capReach; gz <= cz + capReach; gz++) {
          const bucket = capGrid.get(`${gx},${gz}`)
          if (!bucket) continue
          for (let b = 0; b < bucket.length; b++) {
            const j = bucket[b]
            const dj = Math.abs(j - nearIdx)
            if (Math.min(dj, n - dj) < capSkipArc) continue
            const sm = c.samples[j]
            const dx = x - sm.position.x
            const dz = z - sm.position.z
            const dist = Math.hypot(dx, dz)
            if (dist < capRadius) {
              const floorY = sm.position.y - CARVE_DEPTH - 0.15
              if (floorY < out) {
                const t = smoothstep(
                  c.halfWidth + 1.15,
                  c.halfWidth + 1.15 + 22,
                  dist,
                )
                const allowed = lerp(floorY, h, t)
                if (allowed < out) out = allowed
              }
            }
          }
        }
      }
      return out
    }

    const fieldDistance = new Float64Array(nx * nz)
    const smoothMask = new Float32Array(nx * nz)
    const terrainBlend = new Float32Array(nx * nz)
    let pi = 0,
      ui = 0,
      ci = 0
    for (let j = 0; j < nz; j++) {
      const z = az[j]
      for (let i = 0; i < nx; i++) {
        const x = ax[i]
        const edgeDistance = Math.min(
          x - b.minX,
          b.maxX - x,
          z - b.minZ,
          b.maxZ - z,
        )
        const interior = smoothstep(
          FLAT_BORDER,
          TERRAIN_TRANSITION_END,
          edgeDistance,
        )
        const k = j * nx + i
        terrainBlend[k] = interior
        let y = flatHeight
        if (
          i >= region.left &&
          i <= region.right &&
          j >= region.top &&
          j <= region.bottom
        ) {
          const f = this._sampleField(x, z)
          fieldDistance[k] = f.d
          if (interior > 0) {
            let height = this._analyticHeight(f, x, z)
            smoothMask[k] = interior * (1 - smoothstep(150, 260, f.d))
            if (f.d < 100) {
              const near = c.nearest(_siteProbe.set(x, 0, z))
              const sampleIndex = c.sampleIndex(near.s)
              const lateral = Math.abs(near.lateral)
              const side = near.lateral < 0 ? -1 : 1
              const bar = this.corr.barrier[this._ci(sampleIndex, side)]
              smoothMask[k] *= smoothstep(bar + 3.5, bar + 17, lateral)
              if (f.d < 60) {
                height = capToLowerTrack(
                  x,
                  z,
                  height,
                  sampleIndex,
                  lateral,
                  bar,
                )
              }
            }
            y = lerp(flatHeight, height, interior)
          }
        }
        pos[pi++] = x
        pos[pi++] = y
        pos[pi++] = z
        uv[ui++] = x / 3
        uv[ui++] = z / 3
      }
    }
    performance.measure('track:terrain:heights', { start: heightStart })
    const smoothStart = performance.now()
    // Both buffers start with the same heights. Only interior vertices with
    // nonzero weights change, so pinned heights stay valid in both buffers.
    let yCur = new Float32Array(nx * nz)
    const active = new Uint32Array(nx * nz)
    let activeCount = 0
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        yCur[k] = pos[k * 3 + 1]
        if (j > 0 && j < nz - 1 && i > 0 && i < nx - 1 && smoothMask[k]) {
          active[activeCount++] = k
        }
      }
    }
    let yTmp = yCur.slice()
    for (let pass = 0; pass < 12; pass++) {
      for (let i = 0; i < activeCount; i++) {
        const k = active[i]
        const mean =
          (yCur[k - 1] + yCur[k + 1] + yCur[k - nx] + yCur[k + nx]) * 0.25
        yTmp[k] = lerp(yCur[k], mean, 0.5 * smoothMask[k])
      }
      const previous = yCur
      yCur = yTmp
      yTmp = previous
    }
    for (let i = 0; i < activeCount; i++) {
      const k = active[i]
      pos[k * 3 + 1] = yCur[k]
    }
    performance.measure('track:terrain:smoothing', { start: smoothStart })
    // Keep coarse terrain triangles from poking up through sloped or banked
    // run-off / gravel traps (the ribbon sits 0.45 m above _analyticHeight at
    // vertices, but a 9 m chord can crest higher on a steep corner).
    const hw = c.halfWidth
    for (let sIdx = 0; sIdx < n; sIdx++) {
      const sm = c.samples[sIdx]
      for (const side of [-1, 1]) {
        const w = this.corr.runoff[this._ci(sIdx, side)]
        const steps = Math.max(2, Math.ceil(w / 4))
        for (let st = 0; st <= steps; st++) {
          const lat = side * (hw + 1.15 + (w * st) / steps)
          const px = sm.position.x + sm.right.x * lat
          const pz = sm.position.z + sm.right.z * lat
          const roY = this._edgeY(sm, lat)
          const cap = roY - 0.12
          const gi = terrainCell(ax, px)
          const gj = terrainCell(az, pz)
          for (let dj = 0; dj <= 1; dj++) {
            const jj = gj + dj
            if (jj <= region.top || jj >= region.bottom) continue
            for (let di = 0; di <= 1; di++) {
              const ii = gi + di
              if (ii <= region.left || ii >= region.right) continue
              const k = jj * nx + ii
              if (yCur[k] > cap && yCur[k] < roY + 2.5) {
                yCur[k] = cap
                pos[k * 3 + 1] = cap
              }
            }
          }
        }
      }
    }
    appendAdaptiveIndices(
      idx,
      nx,
      region,
      yCur,
      fieldDistance,
      c.halfWidth + 110,
    )
    const terrainIndexCount = idx.length
    appendFlatBorder(idx, nx, nz, region)
    const used = new Uint8Array(nx * nz)
    for (const index of idx) used[index] = 1
    const colorStart = performance.now()
    // Tint the final surface, including the smoothed embankments.
    for (let j = 0; j < nz; j++) {
      const front = Math.max(0, j - 1),
        back = Math.min(nz - 1, j + 1)
      const z = az[j]
      for (let i = 0; i < nx; i++) {
        const x = ax[i]
        const k = j * nx + i
        if (!used[k]) {
          ci += 3
          continue
        }
        // Interpolating per-vertex field colors across kilometer-long
        // triangles makes stripes on the flat surround. Let the turf
        // material supply the variation there and fade the field colors in.
        const blend = terrainBlend[k]
        if (blend === 0) {
          col[ci++] = 1
          col[ci++] = 1
          col[ci++] = 1
          continue
        }
        const y = yCur[k]
        const distance = fieldDistance[k]
        const wild = clamp((distance - 90) / 340, 0, 1)
        const far = clamp((distance - 750) / 2400, 0, 1)
        const left = Math.max(0, i - 1),
          right = Math.min(nx - 1, i + 1)
        const dx =
          (yCur[j * nx + right] - yCur[j * nx + left]) / (ax[right] - ax[left])
        const dz =
          (yCur[back * nx + i] - yCur[front * nx + i]) / (az[back] - az[front])
        const slope = Math.hypot(dx, dz)
        const rockMix = smoothstep(0.18, 0.56, slope) * wild
        const highMix = clamp((y - 18) / 110, 0, 1) * wild
        const patch = seamlessFbm(
          (((x * 0.0042) % 1) + 1) % 1,
          (((z * 0.0042) % 1) + 1) % 1,
          { freq: 7, octaves: 3, seed: 91 },
        )
        const patch2 = seamlessFbm(
          (((x * 0.00042) % 1) + 1) % 1,
          (((z * 0.00042) % 1) + 1) % 1,
          { freq: 3, octaves: 3, seed: 33 },
        )
        const patch3 = seamlessFbm(
          (((x * 0.0135) % 1) + 1) % 1,
          (((z * 0.0135) % 1) + 1) % 1,
          { freq: 9, octaves: 2, seed: 77 },
        )
        // Blend dry meadow patches, lush hollows, elevated scrub and exposed slopes into vertex colour.
        const shade =
          (0.58 + patch * 0.52) * (0.76 + patch2 * 0.46) * (0.88 + patch3 * 0.2)
        const pasture = smoothstep(48, 135, distance)
        const dry = smoothstep(
          0.36,
          0.68,
          patch2 + (patch - 0.5) * 0.23 + highMix * 0.15,
        )
        const base = shade * lerp(0.95, 1.08, wild)
        const cr =
          base * lerp(lerp(0.96, lerp(0.72, 1.82, dry), pasture), 1.36, rockMix)
        const cg =
          base * lerp(lerp(1.02, lerp(0.79, 0.94, dry), pasture), 0.72, rockMix)
        const cb =
          base * lerp(lerp(0.93, lerp(0.86, 0.74, dry), pasture), 1.05, rockMix)
        // Soften contrast slightly in the far field; aerial perspective takes the rest.
        col[ci++] = lerp(1, lerp(cr, cr * 0.84 + 0.14, far), blend)
        col[ci++] = lerp(1, lerp(cg, cg * 0.84 + 0.14, far), blend)
        col[ci++] = lerp(1, lerp(cb, cb * 0.84 + 0.15, far), blend)
      }
    }
    performance.measure('track:terrain:colors', { start: colorStart })
    const g = ribbonGeometry(pos, uv, col, idx)
    g.setAttribute('aTurfDetail', new THREE.BufferAttribute(terrainBlend, 1))

    const mat = assets.material('env/grass', () => {
      const turfMaterial = matteTurf(
        turfGrade.apply(
          new THREE.MeshStandardMaterial({
            ...turfMaps(),
            color: TURF_ALBEDO_TRIM,
            vertexColors: true,
            roughness: 1,
            metalness: 0,
            envMapIntensity: 0.5,
            dithering: true,
          }),
          {
            key: 'field',
            albedoRetention: 0.48,
            stochasticTiling: true,
            shadow: 0x1f251d,
            mid: 0x374032,
            dry: 0x5c5e4b,
            macroA: 0.0125,
            macroB: 0.0016,
            stripeMetres: 2.6,
            stripeAmount: 0.03,
            stripeWorld: true,
            stripeAngle: 0.62,
            fine: 0.08,
          },
        ),
      )
      return blendSurroundTurf(turfMaterial, true)
    })
    mat.normalScale.set(0.85, 0.85)
    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'Terrain'
    mesh.receiveShadow = true

    // Keep long surround triangles out of the game's spatial terrain chunks.
    const allIndices = g.getIndex()!.array
    const surroundGeometry = geometryWithIndex(
      g,
      new THREE.BufferAttribute(allIndices.subarray(terrainIndexCount), 1),
    )
    g.setIndex(
      new THREE.BufferAttribute(allIndices.subarray(0, terrainIndexCount), 1),
    )

    const bounds = new THREE.Box3()
    const point = new THREE.Vector3()
    for (let j = region.top; j <= region.bottom; j++) {
      for (let i = region.left; i <= region.right; i++) {
        bounds.expandByPoint(point.set(ax[i], yCur[j * nx + i], az[j]))
      }
    }
    g.boundingBox = bounds
    g.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere())
    surroundGeometry.boundingBox = new THREE.Box3(
      new THREE.Vector3(ax[0], flatHeight, az[0]),
      new THREE.Vector3(ax[nx - 1], flatHeight, az[nz - 1]),
    )
    surroundGeometry.boundingSphere =
      surroundGeometry.boundingBox.getBoundingSphere(new THREE.Sphere())

    const surroundMaterial = assets.material('env/grass-surround', () =>
      blendSurroundTurf(
        new THREE.MeshStandardMaterial({
          roughness: mat.roughness,
          envMapIntensity: mat.envMapIntensity,
          dithering: mat.dithering,
        }),
        false,
      ),
    )
    const surround = new THREE.Mesh(surroundGeometry, surroundMaterial)
    surround.name = 'TerrainSurround'
    surround.add(buildSurroundHills(b, flatHeight, surroundMaterial))
    return { mesh, surround, x: ax, z: az }
  },
}
