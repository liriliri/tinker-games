/** Main terrain grid mesh and woodland floor shading. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { createFbm } from 'tinker-share/lib/textures/noise'
import {
  SURROUND_STEPS,
  RIDGE_CREST,
  RIDGE_FOOT,
  terrainTopology,
  type GridRegion,
} from './terrainTopology'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { CARVE_DEPTH } from '../environment/common'

import type { Environment } from '../environment'
import { createTrackTurf, FAR_TERRAIN_REACH, _siteProbe } from './terrainShared'

export interface TerrainGrid {
  mesh: THREE.Mesh
  surround: THREE.Mesh
  finishGrading?: (reserved: Uint8Array) => void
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
  autumn: boolean,
) {
  const { x, z, mesh } = grid
  const colour = mesh.geometry.getAttribute('color')
  const cover = new Float32Array(colour.count)
  for (const { elements: m } of trees) {
    const px = m[12]
    const pz = m[14]
    const width = Math.hypot(m[0], m[2])
    const radius = 9 + 3.5 * width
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
        const shade = 0.7 * falloff * falloff
        cover[i] += (1 - cover[i]) * shade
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
  return sampleTerrainGridHeight(
    grid.x,
    grid.z,
    grid.mesh.geometry.getAttribute('position'),
    x,
    z,
  )
}

export function sampleTerrainGridHeight(
  axisX: number[],
  axisZ: number[],
  positions: Pick<THREE.BufferAttribute, 'getY'>,
  x: number,
  z: number,
): number {
  const i = terrainCell(axisX, x)
  const j = terrainCell(axisZ, z)
  const u = clamp((x - axisX[i]) / (axisX[i + 1] - axisX[i]), 0, 1)
  const v = clamp((z - axisZ[j]) / (axisZ[j + 1] - axisZ[j]), 0, 1)
  const stride = axisX.length
  const a = j * stride + i
  const right = positions.getY(a + 1)
  const back = positions.getY(a + stride)
  return u + v <= 1
    ? positions.getY(a) * (1 - u - v) + right * u + back * v
    : positions.getY(a + stride + 1) * (u + v - 1) +
        right * (1 - v) +
        back * (1 - u)
}

export interface TerrainBuffers {
  ax: number[]
  az: number[]
  region: GridRegion
  pos: Float32Array
  uv: Float32Array
  col: Float32Array
  fieldDistance: Float64Array
}

const meadowNoise = createFbm({ freq: 7, octaves: 3, seed: 91 })
const pastureNoise = createFbm({ freq: 3, octaves: 3, seed: 33 })
const detailNoise = createFbm({ freq: 9, octaves: 2, seed: 77 })
const FLAT_BORDER = 160
const TERRAIN_TRANSITION_END = 240

export const terrainMeshPart = {
  _prepareTerrainMesh(this: Environment): TerrainBuffers {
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
    const cellKey = (gx: number, gz: number) =>
      (gx + 32768) * 65536 + (gz + 32768)
    const capGrid = new Map<number, number[]>()
    for (let k = 0; k < n; k++) {
      const p = c.samples[k].position
      const key = cellKey(Math.floor(p.x / capCell), Math.floor(p.z / capCell))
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
          const bucket = capGrid.get(cellKey(gx, gz))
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
        if (edgeDistance < 0) {
          const distance = Math.hypot(
            Math.max(b.minX - x, x - b.maxX, 0),
            Math.max(b.minZ - z, z - b.maxZ, 0),
          )
          const t = (distance / FAR_TERRAIN_REACH) * SURROUND_STEPS
          const ridge = Math.max(
            0,
            Math.min(
              (t - RIDGE_FOOT) / (RIDGE_CREST - RIDGE_FOOT),
              (SURROUND_STEPS - t) / (SURROUND_STEPS - RIDGE_CREST),
            ),
          )
          y += ridge * (20 + 6 * Math.sin(x / 156) + 4 * Math.sin(z / 105))
        }
        if (
          i >= region.left &&
          i <= region.right &&
          j >= region.top &&
          j <= region.bottom
        ) {
          const f = this._sampleField(x, z)
          fieldDistance[k] = f.d
          if (interior > 0) {
            const near =
              f.d < 100 ? c.nearest(_siteProbe.set(x, 0, z)) : undefined
            let height = this._analyticHeight(f, x, z, near)
            smoothMask[k] = interior * (1 - smoothstep(180, 290, f.d))
            if (near) {
              const sampleIndex = c.sampleIndex(near.s)
              const lateral = Math.abs(near.lateral)
              const side = near.lateral < 0 ? -1 : 1
              const bar = this._outerBarrierWidth(sampleIndex, side)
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
    for (let pass = 0; pass < 28; pass++) {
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
    const colorStart = performance.now()
    // Tint the final surface, including the smoothed embankments.
    for (let j = 0; j < nz; j++) {
      const front = Math.max(0, j - 1),
        back = Math.min(nz - 1, j + 1)
      const z = az[j]
      for (let i = 0; i < nx; i++) {
        const x = ax[i]
        const k = j * nx + i
        const blend = terrainBlend[k]
        if (blend === 0) {
          col[ci++] = 0.56
          col[ci++] = 0.68
          col[ci++] = 0.54
          continue
        }
        const y = yCur[k]
        const distance = fieldDistance[k]
        const infield = this.infield(x, z)
        const wild = infield ? 0 : clamp((distance - 90) / 340, 0, 1)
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
        const patch = meadowNoise(
          (((x * 0.0042) % 1) + 1) % 1,
          (((z * 0.0042) % 1) + 1) % 1,
        )
        const patch2 = pastureNoise(
          (((x * 0.00042) % 1) + 1) % 1,
          (((z * 0.00042) % 1) + 1) % 1,
        )
        const patch3 = detailNoise(
          (((x * 0.0135) % 1) + 1) % 1,
          (((z * 0.0135) % 1) + 1) % 1,
        )
        // Blend dry meadow patches, lush hollows, macro field tone, elevated scrub
        // and exposed slopes into vertex colour so distant bare ground reads naturally.
        const macroField =
          0.5 +
          0.5 *
            Math.sin(x * 0.0085 + z * 0.0042) *
            Math.cos(z * 0.0071 - x * 0.0033)
        const macroBand = lerp(0.84, 1.18, macroField)
        const shade =
          (0.58 + patch * 0.52) *
          (0.76 + patch2 * 0.46) *
          (0.88 + patch3 * 0.2) *
          lerp(1, macroBand, wild)
        const pasture = (infield ? 0.22 : 1) * smoothstep(48, 135, distance)
        const dry = smoothstep(
          0.32,
          0.66,
          patch2 +
            (patch - 0.5) * 0.26 +
            (macroField - 0.5) * 0.28 +
            highMix * 0.15,
        )
        const base =
          lerp(shade, 0.95, infield ? 0.62 : 0) * lerp(0.95, 1.08, wild)
        const cr =
          base * lerp(lerp(0.96, lerp(0.78, 1.12, dry), pasture), 1.36, rockMix)
        const cg =
          base * lerp(lerp(1.02, lerp(0.86, 1.04, dry), pasture), 0.72, rockMix)
        const cb =
          base * lerp(lerp(0.93, lerp(0.82, 0.78, dry), pasture), 1.05, rockMix)
        // Soften contrast slightly in the far field; aerial perspective takes the rest.
        col[ci++] = lerp(1, lerp(cr, cr * 0.84 + 0.14, far), blend)
        col[ci++] = lerp(1, lerp(cg, cg * 0.84 + 0.14, far), blend)
        col[ci++] = lerp(1, lerp(cb, cb * 0.84 + 0.15, far), blend)
      }
    }
    performance.measure('track:terrain:colors', { start: colorStart })
    return { ax, az, region, pos, uv, col, fieldDistance }
  },

  _buildTerrain(this: Environment, buffers: TerrainBuffers): TerrainGrid {
    const { ax, az, region, pos, uv, col, fieldDistance } = buffers
    const yCur = new Float32Array(ax.length * az.length)
    const c = this.circuit
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))

    const mat = assets.material('env/grass', createTrackTurf)
    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'Terrain'
    mesh.receiveShadow = true

    const surroundGeometry = new THREE.BufferGeometry()
    const surround = new THREE.Mesh(surroundGeometry, mat)
    surround.receiveShadow = true
    surround.name = 'TerrainSurround'

    // Building plots change heights. Only simplify after their footprint is known.
    function finishGrading(reserved: Uint8Array) {
      for (let i = 0; i < yCur.length; i++) yCur[i] = pos[3 * i + 1]
      const { indices, terrainIndexCount } = terrainTopology(
        ax,
        az,
        region,
        yCur,
        fieldDistance,
        c.halfWidth + 110,
        reserved,
      )
      g.setIndex(indices)
      g.computeVertexNormals()
      const all = g.getIndex()!.array
      for (const [name, attribute] of Object.entries(g.attributes))
        surroundGeometry.setAttribute(name, attribute)
      surroundGeometry.setIndex(
        new THREE.BufferAttribute(all.subarray(terrainIndexCount), 1),
      )
      g.setIndex(
        new THREE.BufferAttribute(all.subarray(0, terrainIndexCount), 1),
      )
      surroundGeometry.computeBoundingBox()
      surroundGeometry.computeBoundingSphere()
    }
    return { mesh, surround, x: ax, z: az, finishGrading }
  },
}
