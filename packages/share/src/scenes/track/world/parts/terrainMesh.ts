/** Main terrain grid mesh and woodland floor shading. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { turf } from 'tinker-share/textures/terrain/turf'
import { hashSeed, seamlessFbm } from 'tinker-share/lib/textures/noise'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { turfGrade } from 'tinker-share/shaders/surfaces/turfGrade'
import { CARVE_DEPTH, VERGE_DROP, _v } from '../environment/common'
import { appendGridIndices, ribbonGeometry } from '../geometry'
import { tiledMaps } from '../materials'
import type { Environment } from '../environment'
import {
  FIELD_PITCH,
  PREVIEW_BERM,
  TURF_ALBEDO_TRIM,
  _siteProbe,
  matteTurf,
  turfMaps,
} from './terrainShared'

const FIELD_TINTS = [
  [0.62, 0.78, 0.82], // lush pasture
  [1.13, 0.92, 0.72], // olive meadow
  [2.25, 1.12, 0.82], // straw
  [1.72, 0.68, 0.58], // turned soil
  [1.68, 0.98, 0.78], // dry grass
] as const

export interface TerrainGrid {
  mesh: THREE.Mesh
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


export const terrainMeshPart = {
  _buildTerrain(this: Environment): TerrainGrid {
    const b = this.bounds
    const ax = this._axis(b.minX, b.maxX)
    const az = this._axis(b.minZ, b.maxZ)
    const nx = ax.length,
      nz = az.length
    const pos = new Float32Array(nx * nz * 3)
    const uv = new Float32Array(nx * nz * 2)
    const col = new Float32Array(nx * nz * 3)
    const idx: number[] = []

    const c = this.circuit
    const n = c.samples.length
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
    const capToLowerTrack = (x: number, z: number, h: number): number => {
      const near = c.nearest(_siteProbe.set(x, 0, z))
      const nearIdx = c.sampleIndex(near.s)
      const nearSide = near.lateral < 0 ? -1 : 1
      const ownBar = this.corr.barrier[this._ci(nearIdx, nearSide)]
      // Never pull terrain out from underneath a track's own barrier shelf.
      if (Math.abs(near.lateral) <= ownBar + 2.0) return h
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

    const smoothMask = new Float32Array(nx * nz)
    let pi = 0,
      ui = 0,
      ci = 0
    for (let j = 0; j < nz; j++) {
      const z = az[j]
      for (let i = 0; i < nx; i++) {
        const x = ax[i]
        const f = this._sampleField(x, z)
        let y = this._analyticHeight(f, x, z)
        if (f.d < 60) y = capToLowerTrack(x, z, y)
        if (c.detail === 'low') {
          const edge = Math.max(b.minX - x, x - b.maxX, b.minZ - z, z - b.maxZ)
          const { innerToe, crest, outerToe, height } = PREVIEW_BERM
          y += height * smoothstep(innerToe, crest, edge) *
            (1 - smoothstep(crest, outerToe, edge))
        }
        const k = j * nx + i
        smoothMask[k] = 1 - smoothstep(150, 260, f.d)
        if (f.d < 100) {
          const near = c.nearest(_siteProbe.set(x, 0, z))
          const side = near.lateral < 0 ? -1 : 1
          const bar = this.corr.barrier[this._ci(c.sampleIndex(near.s), side)]
          smoothMask[k] *= smoothstep(
            bar + 3.5,
            bar + 17,
            Math.abs(near.lateral),
          )
        }
        pos[pi++] = x
        pos[pi++] = y
        pos[pi++] = z
        uv[ui++] = x / 3
        uv[ui++] = z / 3
      }
    }
    // Relax sharp ridge creases and diagonal spikes on steep embankments between
    // adjacent track tiers while keeping the road bed itself pinned.
    const yCur = new Float32Array(nx * nz)
    const yTmp = new Float32Array(nx * nz)
    for (let k = 0; k < nx * nz; k++) yCur[k] = pos[k * 3 + 1]
    for (let pass = 0; pass < 12; pass++) {
      yTmp.set(yCur)
      for (let j = 1; j < nz - 1; j++) {
        const row = j * nx
        for (let i = 1; i < nx - 1; i++) {
          const k = row + i
          if (!smoothMask[k]) continue
          const mean =
            (yCur[k - 1] + yCur[k + 1] + yCur[k - nx] + yCur[k + nx]) * 0.25
          yTmp[k] = lerp(yCur[k], mean, 0.5 * smoothMask[k])
        }
      }
      yCur.set(yTmp)
    }
    for (let k = 0; k < nx * nz; k++) {
      if (smoothMask[k]) pos[k * 3 + 1] = yCur[k]
    }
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
            if (jj < 0 || jj >= nz) continue
            for (let di = 0; di <= 1; di++) {
              const ii = gi + di
              if (ii < 0 || ii >= nx) continue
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
    // Tint the final surface, including the smoothed embankments.
    for (let j = 0; j < nz; j++) {
      const front = Math.max(0, j - 1),
        back = Math.min(nz - 1, j + 1)
      const z = az[j]
      for (let i = 0; i < nx; i++) {
        const x = ax[i]
        const y = yCur[j * nx + i]
        const f = this._sampleField(x, z)
        const wild = clamp((f.d - 90) / 340, 0, 1)
        const far = clamp((f.d - 750) / 2400, 0, 1)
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
        // Follow the hedgerow grid in the valley. On steep or distant
        // slopes, let continuous patches of scrub and earth replace fields.
        const pasture = smoothstep(48, 135, f.d)
        const field = c.track?.street
          ? 0
          : pasture *
            (1 - smoothstep(0.065, 0.2, slope)) *
            (1 -
              smoothstep(
                this.radius + 350,
                this.radius + 700,
                Math.hypot(x - this.centre.x, z - this.centre.z),
              )) *
            (0.52 + 0.37 * patch)
        // Merge parcels along alternating axes, keeping their boundaries
        // aligned with the hedges and breaking up repeating square plots.
        const gx = Math.floor(x / FIELD_PITCH)
        const gz = Math.floor(z / FIELD_PITCH)
        const block = hashSeed(Math.floor(gx / 2) + ':' + Math.floor(gz / 2))
        const strip = block & 1 ? gx : gz
        const tint =
          FIELD_TINTS[hashSeed(String(strip), block) % FIELD_TINTS.length]
        const dry = smoothstep(
          0.36,
          0.68,
          patch2 + (patch - 0.5) * 0.23 + highMix * 0.15,
        )
        const base = shade * lerp(0.95, 1.08, wild)
        let cr = lerp(0.96, lerp(0.72, 1.82, dry), pasture)
        let cg = lerp(1.02, lerp(0.79, 0.94, dry), pasture)
        let cb = lerp(0.93, lerp(0.86, 0.74, dry), pasture)
        cr = base * lerp(lerp(cr, tint[0], field), 1.36, rockMix)
        cg = base * lerp(lerp(cg, tint[1], field), 0.72, rockMix)
        cb = base * lerp(lerp(cb, tint[2], field), 1.05, rockMix)
        // Soften contrast slightly in the far field; aerial perspective takes the rest.
        col[ci++] = lerp(cr, cr * 0.84 + 0.14, far)
        col[ci++] = lerp(cg, cg * 0.84 + 0.14, far)
        col[ci++] = lerp(cb, cb * 0.84 + 0.15, far)
      }
    }
    appendGridIndices(idx, nz, nx, 0, true)

    const g = ribbonGeometry(pos, uv, col, idx)

    const mat = assets.material('env/grass', () =>
      matteTurf(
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
            shadow: 0x1f251d,
            mid: 0x374032,
            dry: 0x5c5e4b,
            dirt: 0x655840,
            macroA: 0.0125,
            macroB: 0.0016,
            stripeMetres: 2.6,
            stripeAmount: 0.03,
            stripeWorld: true,
            stripeAngle: 0.62,
            parcelMetres: FIELD_PITCH,
            parcelAmount: 0.85,
            fine: 0.08,
          },
        ),
      ),
    )
    mat.normalScale.set(0.85, 0.85)
    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'Terrain'
    mesh.receiveShadow = true
    return { mesh, x: ax, z: az }
  },
}
