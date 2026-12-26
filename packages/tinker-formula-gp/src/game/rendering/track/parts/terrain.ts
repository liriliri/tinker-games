/** Terrain, run-off, verge and service road around the circuit. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { GRANDSTAND_WIDTH } from 'tinker-share/models/environments/trackside/grandstandModule'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { trackAsphalt } from '../../textures/surfaceOptions'
import { gravel } from 'tinker-share/textures/terrain/gravel'
import { turf } from 'tinker-share/textures/terrain/turf'
import {
  makeRng,
  hashSeed,
  seamlessFbm,
  ridged,
} from 'tinker-share/lib/textures/noise'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'

import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import {
  type EnvironmentCircuitNearest,
  type EnvironmentCircuitSample,
  type PaintBucket,
  ARMCO,
  CARVE_DEPTH,
  STAND_BACK,
  STAND_FRONT,
  TECPRO,
  TYRES,
  VERGE_DROP,
  VERGE_TAIL,
  WALL,
  _fa,
  _fb,
  _m2,
  _v,
} from '../environment/common'
import { UP, VERGE, crossSlope, vergeDroop } from '../circuit/layout'
import { appendGridIndices, ribbonGeometry, stripGeometry } from '../geometry'
import { tiledMaps } from '../materials'
import { emptySample } from '../circuit/sample'
import { boundsOfXZ } from '../../../../lib/bounds'

import { turfGrade } from 'tinker-share/shaders/surfaces/turfGrade'
import { SPONSORS, trackPaintTexture } from '../environment/textures'
import type { Environment } from '../environment'
import type { VehicleGroundSample } from '../../../car/vehicle'
import { laneLength, pitStart, pitSurfaceY } from './pitlane'

const drivingSample = emptySample()
const _siteProbe = new THREE.Vector3()

/** The baked turf albedo carries 80% of the final colour, so this trim is
 * what actually sets the grass brightness. */
const TURF_ALBEDO_TRIM = 0xc2c2c2

export interface TerrainGrid {
  mesh: THREE.Mesh
  x: number[]
  z: number[]
}

function turfMaps() {
  return assets.maps('env/turfMaps', () => turf.create({ anisotropy: 8 }))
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

export const terrainPart = {
  /**
   * Quaternion for a trackside object that must face the racing surface;
   * right-handed on both sides.
   */

  _faceTrack(
    this: Environment,
    sm: EnvironmentCircuitSample,
    side: number,
    q = new THREE.Quaternion(),
  ): THREE.Quaternion {
    return q.setFromRotationMatrix(
      _m2.makeBasis(
        _fa.copy(sm.tangent).multiplyScalar(-side),
        UP,
        _fb.copy(sm.right).multiplyScalar(-side),
      ),
    )
  },
  _alongTrack(
    this: Environment,
    sm: EnvironmentCircuitSample,
    q = new THREE.Quaternion(),
  ): THREE.Quaternion {
    return q.setFromRotationMatrix(
      _m2.makeBasis(_fa.copy(sm.tangent), UP, _fb.copy(sm.right)),
    )
  },
  _computeBounds(this: Environment): void {
    const { minX, maxX, minZ, maxZ } = boundsOfXZ(
      this.circuit.samples,
      (s) => s.position,
    )
    this.trackBox = { minX, maxX, minZ, maxZ }
    const pad = 300
    this.bounds = {
      minX: minX - pad,
      maxX: maxX + pad,
      minZ: minZ - pad,
      maxZ: maxZ + pad,
    }
    this.centre = new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2)
    this.radius = Math.hypot(maxX - minX, maxZ - minZ) * 0.5
  },
  _ci(this: Environment, i: number, side: number): number {
    return i * 2 + (side > 0 ? 1 : 0)
  },
  _computeCorridor(this: Environment): void {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const runoff = new Float32Array(n * 2)
    const margin = new Float32Array(n * 2)
    const gravelA = new Float32Array(n * 2)
    const paintA = new Float32Array(n * 2)
    const tail = new Float32Array(n * 2)
    const carve = new Float32Array(n * 2)
    const type = new Uint8Array(n * 2)
    const skip = new Uint8Array(n * 2)

    const cornerId = new Int32Array(n).fill(-1)
    let cid = -1,
      last = -999
    for (let i = 0; i < n; i++) {
      if (Math.abs(c.samples[i].curvature) > 0.0026) {
        if (i - last > 14) cid++
        cornerId[i] = cid
        last = i
      }
    }
    const corners = []
    for (let k = 0; k <= cid; k++) {
      const r = makeRng(hashSeed(`corner-${k}`))
      const roll = r()
      corners.push({
        paved: roll < 0.45,
        gravel: roll >= 0.45 && roll < 0.8,
        blue: r() < 0.3,
        tyres: r() < 0.55,
        room: 0.72 + r() * 0.62,
      })
    }
    const breathe = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const u = i / n
      breathe[i] =
        1 +
        0.3 *
          (seamlessFbm(u, 0.31, { freq: 7, octaves: 3, seed: 613 }) * 2 - 1) +
        0.14 *
          (seamlessFbm(u, 0.77, { freq: 19, octaves: 2, seed: 941 }) * 2 - 1)
    }

    this.pitFrom = c.wrapS(-430)
    this.pitTo = c.wrapS(250)
    const inPit = (s: number): boolean =>
      this.pitFrom < this.pitTo
        ? s >= this.pitFrom && s <= this.pitTo
        : s >= this.pitFrom || s <= this.pitTo

    const isStreet = !!c.track?.street
    for (let i = 0; i < n; i++) {
      const sm = c.samples[i]
      const k = sm.curvature
      const ak = Math.abs(k)
      const sev = clamp((ak - 0.0016) / 0.0095, 0, 1)
      const corner = cornerId[i] >= 0 ? corners[cornerId[i]] : null
      const pit = inPit(sm.s)
      for (const side of [-1, 1]) {
        const ix = this._ci(i, side)
        const outside = Math.sign(k) !== side && ak > 0.0016
        if (isStreet) {
          runoff[ix] = outside ? 0.8 + 1.4 * sev : 0.45
          margin[ix] = 0.35
          gravelA[ix] = 0
          paintA[ix] = 0
          if (pit && side < 0) {
            runoff[ix] = 1.8
            margin[ix] = 0.6
            skip[ix] = 1
            type[ix] = WALL
          } else if (pit) {
            type[ix] = WALL
          } else if (outside && sev > 0.5) {
            type[ix] = TECPRO
          } else {
            type[ix] = ARMCO
          }
          continue
        }
        const room = corner ? corner.room : 1
        const br = breathe[i] * (outside ? room : 1)
        runoff[ix] = (outside ? 4.2 + 21 * sev * sev : 3.4 + 2.5 * sev) * br
        margin[ix] =
          (outside ? 3.0 + 5.5 * (1 - sev) : 5.0 + 3.0 * (1 - sev)) *
          (2 - clamp(br, 0.6, 1.4))
        gravelA[ix] =
          outside && corner && corner.gravel ? smoothstep(0.18, 0.55, sev) : 0
        // Paved apron only where the corner is paved, reaching as far as the run-off.
        paintA[ix] =
          outside && corner && corner.paved ? smoothstep(0.06, 0.3, sev) : 0
        if (corner && corner.blue) paintA[ix] *= -1 // sign selects blue paint

        if (pit && side < 0) {
          runoff[ix] = 1.8
          margin[ix] = 0.6
          gravelA[ix] = 0
          paintA[ix] = 0
          skip[ix] = 1
          type[ix] = WALL
        } else if (pit) {
          type[ix] = WALL
        } else if (outside && sev > 0.55 && corner && corner.tyres)
          type[ix] = TYRES
        else if (outside && sev > 0.42) type[ix] = TECPRO
        else type[ix] = ARMCO
      }
    }

    const smooth = (arr: Float32Array, passes: number): void => {
      const tmp = new Float32Array(arr.length)
      for (let p = 0; p < passes; p++) {
        for (let i = 0; i < n; i++) {
          for (let s = 0; s < 2; s++) {
            const a = arr[((i - 1 + n) % n) * 2 + s],
              b = arr[((i + 1) % n) * 2 + s]
            tmp[i * 2 + s] = arr[i * 2 + s] * 0.5 + (a + b) * 0.25
          }
        }
        arr.set(tmp)
      }
    }
    smooth(runoff, isStreet ? 6 : 22)
    smooth(margin, isStreet ? 6 : 22)
    smooth(gravelA, 10)
    smooth(paintA, 8)

    const barrier = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) {
      for (const side of [-1, 1]) {
        const ix = this._ci(i, side)
        barrier[ix] = hw + 1.15 + runoff[ix] + margin[ix]
      }
    }

    // Prevent barriers from folding across tight corner centres or invading
    // neighbouring track legs on compact/hairpin circuits.
    const cap = new Float32Array(n * 2)
    const minBarrier = hw + 1.8
    const maxCheck = 90
    const cell = 45
    const grid = new Map<string, number[]>()
    for (let i = 0; i < n; i++) {
      const p = c.samples[i].position
      const key = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`
      let bucket = grid.get(key)
      if (!bucket) grid.set(key, (bucket = []))
      bucket.push(i)
    }
    const skipArc = Math.ceil(45 / c.step)
    const reach = Math.ceil(maxCheck / cell)
    for (let i = 0; i < n; i++) {
      const sm = c.samples[i]
      const cx = Math.floor(sm.position.x / cell)
      const cz = Math.floor(sm.position.z / cell)
      const k = sm.curvature
      for (const side of [-1, 1]) {
        const ix = this._ci(i, side)
        let limit = maxCheck
        if (side * k > 0.001) {
          limit = Math.min(limit, Math.max(minBarrier, (1 / Math.abs(k)) * 0.82))
        }
        const nx = sm.right.x * side
        const nz = sm.right.z * side
        for (let gx = cx - reach; gx <= cx + reach; gx++) {
          for (let gz = cz - reach; gz <= cz + reach; gz++) {
            const bucket = grid.get(`${gx},${gz}`)
            if (!bucket) continue
            for (let b = 0; b < bucket.length; b++) {
              const j = bucket[b]
              const dj = Math.abs(i - j)
              if (Math.min(dj, n - dj) < skipArc) continue
              const q = c.samples[j].position
              const dx = q.x - sm.position.x
              const dz = q.z - sm.position.z
              const along = dx * nx + dz * nz
              if (along <= 0) continue
              const dist = Math.hypot(dx, dz)
              if (dist >= maxCheck) continue
              const tang = Math.abs(dx * sm.tangent.x + dz * sm.tangent.z)
              if (tang < Math.max(18, along * 0.75)) {
                limit = Math.min(limit, Math.max(minBarrier, dist * 0.5 - 1.5))
              }
            }
          }
        }
        cap[ix] = limit
      }
    }
    const capSmooth = new Float32Array(cap)
    for (let p = 0; p < 12; p++) {
      const tmp = new Float32Array(capSmooth.length)
      for (let i = 0; i < n; i++) {
        for (let s = 0; s < 2; s++) {
          const ix = i * 2 + s
          const a = capSmooth[((i - 1 + n) % n) * 2 + s]
          const b = capSmooth[((i + 1) % n) * 2 + s]
          tmp[ix] = Math.min(cap[ix], capSmooth[ix] * 0.5 + (a + b) * 0.25)
        }
      }
      capSmooth.set(tmp)
    }

    for (let i = 0; i < n; i++) {
      for (const side of [-1, 1]) {
        const ix = this._ci(i, side)
        const base = hw + 1.15
        if (barrier[ix] > capSmooth[ix]) {
          barrier[ix] = capSmooth[ix]
          const avail = Math.max(0, barrier[ix] - base)
          const oldExtra = runoff[ix] + margin[ix]
          if (oldExtra > 0) {
            const scale = avail / oldExtra
            runoff[ix] *= scale
            margin[ix] *= scale
          } else {
            runoff[ix] = 0
            margin[ix] = 0
          }
        }
        const tailMax = isStreet ? 3.5 : VERGE_TAIL
        const tailCap = Math.max(0.5, capSmooth[ix] + 1.5 - barrier[ix])
        tail[ix] = skip[ix] ? 0.5 : Math.min(tailMax, tailCap)
        carve[ix] = skip[ix] ? hw + 34 : barrier[ix] + tail[ix]
      }
    }

    this.corr = {
      runoff,
      margin,
      barrier,
      tail,
      carve,
      gravel: gravelA,
      paint: paintA,
      type,
      skip,
      n,
    }
  },
  _apron(this: Environment, ck: number): number {
    return clamp(ck / 16, 0, 1) * 0.5 + clamp((ck - 16) / 28, 0, 1) * 1.15
  },
  /**
   * Ground height at a lateral offset from a sample; matches `_buildRoad` exactly
   * out to the verge (±(hw + 1.1)) and continues smoothly beyond, gluing run-off
   * and barriers to the road.
   */

  _edgeY(this: Environment, sm: EnvironmentCircuitSample, lat: number): number {
    const hw = this.circuit.halfWidth
    const a = Math.abs(lat)
    const clamped = Math.min(a, hw + 1.1)
    const sgn = lat < 0 ? -1 : 1
    const camber = crossSlope(hw, sm.banking, sgn * clamped)
    const verge = 0.09 * clamp((a - hw) / 1.1, 0, 1)
    return (
      sm.position.y + camber - verge - this._apron(Math.max(0, a - (hw + 1.1)))
    )
  },
  _vergeY(
    this: Environment,
    i: number,
    side: number,
    lat: number,
    dropT?: number,
  ): number {
    const ix = this._ci(i, side)
    const sm = this.circuit.samples[i]
    const inner = this.circuit.halfWidth + 1.15 + this.corr.runoff[ix]
    const outer = this.corr.barrier[ix] + this.corr.tail[ix]
    const t =
      dropT ??
      clamp((Math.abs(lat) - inner) / Math.max(0.5, outer - inner), 0, 1)
    return this._edgeY(sm, lat) - 0.015 - VERGE_DROP * t * t * t
  },
  sampleDrivingGround(
    this: Environment,
    s: number,
    lateral: number,
    out: VehicleGroundSample,
  ): void {
    const c = this.circuit
    const hw = c.halfWidth
    const a = Math.abs(lateral)
    const sm = c.sampleAt(s, drivingSample)
    out.height = this._edgeY(sm, lateral)
    out.gravel = 0
    out.grass = 0
    if (a <= hw) return
    if (a <= hw + VERGE + 0.5) {
      out.height =
        sm.position.y +
        crossSlope(hw, sm.banking, lateral) -
        vergeDroop(hw, a) -
        0.045 * clamp((a - hw - VERGE) / 0.5, 0, 1)
      return
    }

    if (
      lateral <= -(hw + 3.4) &&
      a <= hw + 21 &&
      c.wrapS(s - pitStart) <= laneLength
    ) {
      out.height = pitSurfaceY(this, sm, lateral)
      return
    }

    const side = Math.sign(lateral)
    const row = sm.s / c.step
    const i = c.sampleIndex(s)
    const from = this._ci(i, side)
    const to = this._ci((i + 1) % this.corr.n, side)
    const t = row - Math.floor(row)
    const { runoff, barrier, tail, gravel } = this.corr
    const width = lerp(runoff[from], runoff[to], t)
    const inner = hw + 1.15 + width
    const outer = lerp(barrier[from] + tail[from], barrier[to] + tail[to], t)
    const gravelMask =
      lerp(gravel[from], gravel[to], t) *
      smoothstep(0.3, 0.52, (a - hw - 1.15) / width)
    out.grass = smoothstep(inner - 0.25, inner + 0.25, a)
    out.gravel = smoothstep(0.42, 0.58, gravelMask) * (1 - out.grass)
    if (a > inner) {
      const drop = clamp((a - inner) / Math.max(0.5, outer - inner), 0, 1)
      out.height -= 0.015 * out.grass + VERGE_DROP * drop ** 3
    }
    if (a > outer - 3) {
      const x = sm.position.x + sm.right.x * lateral
      const z = sm.position.z + sm.right.z * lateral
      out.height = lerp(
        out.height,
        this.terrainHeightAt(x, z),
        smoothstep(outer - 3, outer, a),
      )
    }
  },
  /**
   * Coarse 30 m field of track-influenced elevation and distance, so the fine
   * terrain grid needs only a handful of `circuit.nearest` calls.
   */

  _buildBaseField(this: Environment): void {
    const b = this.trackBox
    const pad = 460
    const step = 30
    const x0 = b.minX - pad,
      z0 = b.minZ - pad
    const nx = Math.ceil((b.maxX - b.minX + pad * 2) / step) + 1
    const nz = Math.ceil((b.maxZ - b.minZ + pad * 2) / step) + 1
    const y = new Float32Array(nx * nz)
    const d = new Float32Array(nx * nz)
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const near = this.circuit.nearest(
          _v.set(x0 + i * step, 0, z0 + j * step),
        )
        y[j * nx + i] = near.surfaceY
        d[j * nx + i] = Math.abs(near.lateral)
      }
    }
    this._field = { x0, z0, step, nx, nz, y, d }
  },
  _inStructure(this: Environment, x: number, z: number, margin = 0): boolean {
    const list = this._stands
    if (!list) return false
    for (let i = 0; i < list.length; i++) {
      const st = list[i]
      const dx = x - st.p.x
      const dz = z - st.p.z
      const along = dx * st.sm.tangent.x + dz * st.sm.tangent.z
      const outward = (dx * st.sm.right.x + dz * st.sm.right.z) * st.side
      if (
        Math.abs(along) <= GRANDSTAND_WIDTH / 2 + margin &&
        outward >= -STAND_FRONT - margin &&
        outward <= STAND_BACK + margin
      )
        return true
    }
    return false
  },
  _sampleField(
    this: Environment,
    x: number,
    z: number,
  ): { y: number; d: number } {
    const f = this._field
    const fx = clamp((x - f.x0) / f.step, 0, f.nx - 1.001)
    const fz = clamp((z - f.z0) / f.step, 0, f.nz - 1.001)
    const i = Math.floor(fx),
      j = Math.floor(fz)
    const tx = fx - i,
      tz = fz - j
    const k = j * f.nx + i
    const y = lerp(
      lerp(f.y[k], f.y[k + 1], tx),
      lerp(f.y[k + f.nx], f.y[k + f.nx + 1], tx),
      tz,
    )
    const d = lerp(
      lerp(f.d[k], f.d[k + 1], tx),
      lerp(f.d[k + f.nx], f.d[k + f.nx + 1], tx),
      tz,
    )
    const ex = Math.max(f.x0 - x, 0, x - (f.x0 + (f.nx - 1) * f.step))
    const ez = Math.max(f.z0 - z, 0, z - (f.z0 + (f.nz - 1) * f.step))
    return { y, d: d + Math.hypot(ex, ez) }
  },
  _relief(this: Environment, x: number, z: number): number {
    const dist = Math.hypot(x - this.centre.x, z - this.centre.z)
    const u1 = (((x * 0.00055 + 8) % 1) + 1) % 1,
      v1 = (((z * 0.00055 + 3) % 1) + 1) % 1
    const u2 = (((x * 0.0019 + 2) % 1) + 1) % 1,
      v2 = (((z * 0.0019 + 5) % 1) + 1) % 1
    const broad = seamlessFbm(u1, v1, { freq: 4, octaves: 4, seed: 555 }) - 0.5
    const ridge = ridged(u2, v2, { freq: 5, octaves: 4, seed: 217 })
    // Gentle enclosing valley bowl: rises modestly above the circuit to seat
    // mid-ring trees and buildings without blocking the distant mountain skyline.
    const bowl = smoothstep(this.radius * 0.78, this.radius * 1.55, dist)
    return broad * (8 + 8 * bowl) + ridge * (2 + 3 * bowl) + bowl * 12
  },
  terrainHeightAt(this: Environment, x: number, z: number): number {
    if (this.terrain) return sampleTerrainHeight(this.terrain, x, z)
    return this._analyticHeight(this._sampleField(x, z), x, z)
  },
  terrainSlopeAt(
    this: Environment,
    x: number,
    z: number,
    span = 2,
  ): number {
    const dx =
      this.terrainHeightAt(x + span, z) - this.terrainHeightAt(x - span, z)
    const dz =
      this.terrainHeightAt(x, z + span) - this.terrainHeightAt(x, z - span)
    return Math.hypot(dx, dz) / (span * 2)
  },
  /** Single source of truth for placing trackside objects on flat ground outside ALL barriers and grandstands. */
  isSiteClear(
    this: Environment,
    x: number,
    z: number,
    margin: number,
    maxSlope?: number,
  ): boolean {
    const c = this.circuit
    const near = c.nearest(_siteProbe.set(x, 0, z))
    const side = Math.sign(near.lateral) || 1
    const barrier = this._outerBarrierWidth(c.sampleIndex(near.s), side)
    if (Math.abs(near.lateral) < barrier + margin) return false
    if (this._inStructure(x, z, margin)) return false
    if (maxSlope !== undefined && this.terrainSlopeAt(x, z) > maxSlope)
      return false
    return true
  },
  _analyticHeight(
    this: Environment,
    f: { y: number; d: number },
    x: number,
    z: number,
  ): number {
    if (f.d < 150)
      return this._carvedHeight(this.circuit.nearest(_v.set(x, 0, z)), x, z)
    const blend = clamp((f.d - 150) / 260, 0, 1)
    return lerp(f.y - CARVE_DEPTH, f.y + this._relief(x, z), blend * blend)
  },
  _carvedHeight(
    this: Environment,
    near: EnvironmentCircuitNearest,
    x: number,
    z: number,
  ): number {
    const side = near.lateral < 0 ? -1 : 1
    const i = this.circuit.sampleIndex(near.s)
    const outer = this.corr.carve[this._ci(i, side)]
    const a = Math.abs(near.lateral)
    const sm = this.circuit.samples[i]
    const carved = this._edgeY(sm, side * Math.min(a, outer)) - CARVE_DEPTH
    const blend = clamp((a - outer) / 200, 0, 1)
    return lerp(carved, near.surfaceY + this._relief(x, z), blend * blend)
  },
  _axis(this: Environment, minV: number, maxV: number): number[] {
    const CORE = this.circuit.track?.street ? 6 : 9
    const arr: number[] = []
    for (let v = minV; v <= maxV + CORE; v += CORE) arr.push(v)
    const lo = arr[0],
      hi = arr[arr.length - 1]
    const left = []
    let s = CORE,
      v = lo
    while (v > lo - 6500) {
      s *= 1.27
      v -= s
      left.push(v)
    }
    left.reverse()
    const right = []
    s = CORE
    v = hi
    while (v < hi + 6500) {
      s *= 1.27
      v += s
      right.push(v)
    }
    return left.concat(arr, right)
  },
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
                const allowed = lerp(floorY, out, t)
                if (allowed < out) out = allowed
              }
            }
          }
        }
      }
      return out
    }

    const smoothMask = new Uint8Array(nx * nz)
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
        if (f.d < 80) {
          const near = c.nearest(_siteProbe.set(x, 0, z))
          const side = near.lateral < 0 ? -1 : 1
          const bar = this.corr.barrier[this._ci(c.sampleIndex(near.s), side)]
          if (Math.abs(near.lateral) > bar + 3.5) smoothMask[j * nx + i] = 1
        }
        pos[pi++] = x
        pos[pi++] = y
        pos[pi++] = z
        uv[ui++] = x / 3
        uv[ui++] = z / 3

        const wild = clamp((f.d - 90) / 340, 0, 1)
        const far = clamp((f.d - 750) / 2400, 0, 1)
        // Estimate local terrain slope so steep hillsides expose earthy/rocky tint instead of flat turf green.
        const hX = this._analyticHeight(this._sampleField(x + 12, z), x + 12, z)
        const hZ = this._analyticHeight(this._sampleField(x, z + 12), x, z + 12)
        const slope = clamp(Math.hypot(hX - y, hZ - y) / 12, 0, 1)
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
        const dryPatch = smoothstep(0.46, 0.8, patch2) * wild
        const base = shade * lerp(0.95, 1.14, wild)
        let cr = base * lerp(0.96, 1.12, dryPatch * 0.7 + highMix * 0.45)
        let cg = base * lerp(1.02, 1.0, dryPatch * 0.5 + highMix * 0.35)
        let cb = base * lerp(0.93, 0.8, dryPatch * 0.65 + highMix * 0.5)
        // Steep faces shift toward warm grey-brown earth/rock.
        const rockL = base * 1.02
        cr = lerp(cr, rockL * 1.14, rockMix * 0.72)
        cg = lerp(cg, rockL * 0.99, rockMix * 0.72)
        cb = lerp(cb, rockL * 0.83, rockMix * 0.72)
        // Soften contrast slightly in the far field; aerial perspective takes the rest.
        col[ci++] = lerp(cr, cr * 0.84 + 0.14, far)
        col[ci++] = lerp(cg, cg * 0.84 + 0.14, far)
        col[ci++] = lerp(cb, cb * 0.84 + 0.15, far)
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
          yTmp[k] =
            yCur[k] * 0.5 +
            (yCur[k - 1] + yCur[k + 1] + yCur[k - nx] + yCur[k + nx]) * 0.125
        }
      }
      yCur.set(yTmp)
    }
    for (let k = 0; k < nx * nz; k++) {
      if (smoothMask[k]) pos[k * 3 + 1] = yCur[k]
    }
    appendGridIndices(idx, nz, nx, 0, true)

    const g = ribbonGeometry(pos, uv, col, idx)

    const mat = assets.material('env/grass', () =>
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
          albedoRetention: 0.8,
          shadow: 0x1f251d,
          mid: 0x374032,
          dry: 0x5c5e4b,
          dirt: 0x655840,
          macroA: 0.0125,
          macroB: 0.0016,
          stripeMetres: 2.6,
          stripeAmount: 0.048,
          stripeWorld: true,
          stripeAngle: 0.62,
          parcelMetres: 158,
          parcelAmount: 0.85,
          fine: 0.065,
        },
      ),
    )
    mat.normalScale.set(0.85, 0.85)
    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'Terrain'
    mesh.receiveShadow = true
    return { mesh, x: ax, z: az }
  },
  _buildRunOff(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const COLS = 9
    const pos = [],
      uv = [],
      col = [],
      blend = [],
      edge = [],
      idx: number[] = []
    let base = 0

    for (const side of [-1, 1]) {
      const rows = n + 1
      for (let r = 0; r < rows; r++) {
        const i = r % n
        const sm = c.samples[i]
        const ix = this._ci(i, side)
        const w = this.corr.runoff[ix]
        const gAmt = this.corr.gravel[ix]
        const pAmt = this.corr.paint[ix]
        const ak = Math.abs(sm.curvature)
        const outside = Math.sign(sm.curvature) !== side && ak > 0.0016
        const cAstro = outside
          ? smoothstep(0.002, 0.006, ak)
          : 0.28 * smoothstep(0.0026, 0.0075, ak)
        const macro = seamlessFbm(
          (((sm.position.x * 0.006) % 1) + 1) % 1,
          (((sm.position.z * 0.006) % 1) + 1) % 1,
          { freq: 6, octaves: 3, seed: 401 },
        )
        for (let cix = 0; cix < COLS; cix++) {
          // Columns must run in increasing signed lateral for the ground-ribbon
          // winding rule (right x tangent = +up) to hold.
          const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
          const tt = Math.pow(t, 1.35)
          const lat = side * (hw + 1.15 + tt * w)
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat)
          pos.push(_v.x, _v.y, _v.z)
          uv.push(lat / 4, (r * c.step) / 4)

          /**
           * Commit to one material: `gAmt` is low-pass filtered ten times along
           * the arc, so a gravel corner fades in over ~100 m. Mixing asphalt and
           * gravel at pixel scale turns two uncorrelated high-frequency noises
           * into visible pixel dirt.
           */
          // Soften the vertex-level gravel ramp so the fragment-level noise can
          // carve an organic, non-linear boundary instead of a straight wedge.
          const gravelHere = gAmt * smoothstep(0.22, 0.62, tt)
          const paintHere =
            Math.abs(pAmt) *
            (1 - smoothstep(3.4, 6.2, tt * w)) *
            (1 - gravelHere)
          const scuff =
            (1 - smoothstep(0.2, 1.3, tt * w)) * (0.55 + 0.45 * macro)
          blend.push(gravelHere, paintHere, pAmt < 0 ? 1 : 0, scuff)
          /**
           * Astroturf: a 0.5-1 m synthetic green strip immediately outboard of
           * the kerb, owned by this ribbon because it covers the first metre out.
           */
          const edgeM = tt * w
          const astro =
            clamp(cAstro, 0, 1) *
            (1 - smoothstep(0.55, 1.05, edgeM)) *
            (0.72 + 0.28 * macro)
          edge.push(astro)

          const dust = clamp(1 - (tt * w) / 6, 0, 1)
          const shade = (0.74 + macro * 0.28) * lerp(1.0, 1.07, dust)
          col.push(shade * 1.02, shade, shade * 0.98)
        }
      }
      appendGridIndices(idx, rows, COLS, base)
      base += rows * COLS
    }

    const g = ribbonGeometry(pos, uv, col, idx)
    g.setAttribute('aBlend', new THREE.Float32BufferAttribute(blend, 4))
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1))

    const asphaltMaps = tiledMaps('env/runoffMaps', () =>
      asphalt.create(trackAsphalt.runoff),
    )
    const gravelMaps = tiledMaps('env/gravelMaps', () => gravel.create({}))

    const mat = assets.material('env/runoff', () => {
      const m = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(asphaltMaps),
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.45,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
        dithering: true,
      })
      const K = (4 / 1.5).toFixed(4) // asphalt worldSize / gravel worldSize
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uGravelMap = { value: gravelMaps.map }
        shader.uniforms.uGravelNrm = { value: gravelMaps.normalMap }
        // Run-off paint: dust, tyre rubber and two winters of UV, so the green is
        // muted rather than a bright display colour.
        shader.uniforms.uPaintA = { value: new THREE.Color(0x4a6b40) }
        shader.uniforms.uPaintB = { value: new THREE.Color(0x2f5580) }
        shader.uniforms.uAstro = { value: new THREE.Color(0x3f5c37) }
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec4 aBlend;\nattribute float aEdge;\nvarying vec4 vBlend;\nvarying float vEdge;',
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n\tvBlend = aBlend;\n\tvEdge = aEdge;',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform sampler2D uGravelMap;
uniform sampler2D uGravelNrm;
uniform vec3 uPaintA;
uniform vec3 uPaintB;
uniform vec3 uAstro;
varying vec4 vBlend;
varying float vEdge;`,
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
{
  float gShape = texture2D( uGravelMap, vMapUv * 0.055 ).r * 0.65
               + texture2D( uGravelMap, vMapUv * 0.16 ).g * 0.35;
  float gv = smoothstep( 0.30, 0.70, vBlend.x + ( gShape - 0.5 ) * 0.28 );
  vec3 gcol = texture2D( uGravelMap, vMapUv * ${K} ).rgb;
  gcol *= 0.90 + 0.34 * texture2D( uGravelMap, vMapUv * 0.29 ).g;
  // Gravel needs structure below the tile's mip range: ~25 m tonal blotches
  // plus drag ruts along lateral (u), hence the 30:1 anisotropic scale.
  float gBlotch = texture2D( uGravelMap, vMapUv * vec2( 0.155, 0.135 ) ).r;
  float gRut = texture2D( uGravelMap, vMapUv * vec2( 0.14, 2.10 ) ).g;
  float gDrag = texture2D( uGravelMap, vMapUv * vec2( 0.10, 5.30 ) ).b;
  gcol *= 0.70 + 0.62 * gBlotch;
  gcol *= 0.74 + 0.54 * gRut;
  gcol *= mix( 1.0, 0.58, smoothstep( 0.62, 0.90, gDrag ) );
  gcol = mix( gcol, vec3( dot( gcol, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.42 )
       * vec3( 1.035, 1.000, 0.960 );
  diffuseColor.rgb = mix( diffuseColor.rgb, gcol, gv );
  float pv = vBlend.y * ( 1.0 - gv ) * 0.88;
  vec3 paint = mix( uPaintA, uPaintB, vBlend.z );
  float luma = dot( diffuseColor.rgb, vec3( 0.333 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, paint * ( 0.62 + 1.9 * luma ), pv );
    diffuseColor.rgb = mix( diffuseColor.rgb,
    diffuseColor.rgb * vec3( 0.90, 0.82, 0.70 ) + vec3( 0.030, 0.024, 0.014 ),
    clamp( vBlend.w, 0.0, 1.0 ) * 0.85 );
  {
    float av = clamp( vEdge, 0.0, 1.0 ) * ( 1.0 - gv );
    float pile = 0.70 + 0.60 * texture2D( uGravelMap, vMapUv * vec2( 8.0, 1.4 ) ).g;
    float luma = dot( diffuseColor.rgb, vec3( 0.333 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, uAstro * pile * ( 0.55 + 1.5 * luma ), av * 0.90 );
  }
}`,
          )
          .replace(
            'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
            `vec3 mapN = mix( texture2D( normalMap, vNormalMapUv ).xyz,
                             texture2D( uGravelNrm, vNormalMapUv * ${K} ).xyz,
                             smoothstep( 0.22, 0.72, vBlend.x ) ) * 2.0 - 1.0;`,
          )
      }
      m.customProgramCacheKey = () => 'env-runoff'
      return m
    })

    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'RunOff'
    mesh.receiveShadow = true
    return mesh
  },
  /**
   * Mown grass verge from the run-off edge out past the barrier; shares `_edgeY`
   * with its neighbours and lands 2 cm proud of the terrain grid.
   */

  _buildVerge(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const COLS = 6
    const pos = [],
      uv = [],
      col = [],
      idx: number[] = []
    let base = 0

    for (const side of [-1, 1]) {
      const rows = n + 1
      for (let r = 0; r < rows; r++) {
        const i = r % n
        const sm = c.samples[i]
        const ix = this._ci(i, side)
        const inner = hw + 1.15 + this.corr.runoff[ix]
        const outer = this.corr.barrier[ix] + this.corr.tail[ix]
        // Mown in 41 m bands, so reflectance flips at that pitch, which broadcast
        // cameras pick up.
        const stripe = 0.965 + 0.07 * (Math.floor(sm.s / 41) % 2)
        const macro = seamlessFbm(
          (((sm.position.x * 0.011) % 1) + 1) % 1,
          (((sm.position.z * 0.011) % 1) + 1) % 1,
          { freq: 6, octaves: 3, seed: 211 },
        )
        // The verge must not end exactly at `barrier + tail` all lap, or a hard
        // tonal cut leaves no terrain underneath in the fringe; `fray` only eats
        // inward, so it can never cross the barrier.
        const fray =
          0.55 +
          2.5 *
            seamlessFbm(
              (((sm.position.x * 0.028) % 1) + 1) % 1,
              (((sm.position.z * 0.028) % 1) + 1) % 1,
              { freq: 11, octaves: 2, seed: 823 },
            )
        const frayScale = clamp((this.corr.tail[ix] - 2.0) / 6.0, 0, 1)
        for (let cix = 0; cix < COLS; cix++) {
          const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
          const lat =
            side *
            (lerp(inner, outer, t) -
              fray * frayScale * smoothstep(0.62, 1.0, t))
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._vergeY(i, side, lat, t)
          pos.push(_v.x, _v.y, _v.z)
          uv.push(lat / 3, sm.s / 3)
          const dirt = 1 - smoothstep(0.0, 0.18, t)
          const shadowed = smoothstep(0.62, 1.0, t)
          // Matched to the open field's vertex-colour mean (~0.86); sitting ~13 %
          // brighter put a hard bright band along the track.
          const shade =
            stripe *
            (0.7 + macro * 0.36) *
            lerp(1.06, 0.93, clamp(t * 1.4, 0, 1)) *
            lerp(1.0, 0.74, shadowed)
          col.push(
            shade * lerp(1.0, 1.62, dirt),
            shade * lerp(1.0, 1.4, dirt),
            shade * lerp(1.0, 1.06, dirt),
          )
        }
      }
      appendGridIndices(idx, rows, COLS, base)
      base += rows * COLS
    }

    const g = ribbonGeometry(pos, uv, col, idx)

    const mat = assets.material('env/verge', () =>
      turfGrade.apply(
        new THREE.MeshStandardMaterial({
          ...turfMaps(),
          color: TURF_ALBEDO_TRIM,
          vertexColors: true,
          roughness: 1,
          metalness: 0,
          envMapIntensity: 0.5,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
          dithering: true,
        }),
        {
          key: 'verge',
          albedoRetention: 0.8,
          shadow: 0x1e251d,
          mid: 0x364032,
          dry: 0x5a5e4a,
          dirt: 0x655840,
          // The mown stripes are the track a ride-on mower leaves behind.
          stripeMetres: 2.9,
          stripeAxis: 1,
          stripeAmount: 0.15,
          uvPerMetre: 1 / 3,
          macroA: 0.021,
          macroB: 0.0028,
          fine: 0.075,
        },
      ),
    )
    mat.normalScale.set(1.4, 1.4)
    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'Verge'
    mesh.receiveShadow = true
    return mesh
  },
  _buildServiceRoad(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const COLS = 3
    const INNER = 3.2,
      OUTER = 7.9
    const pos = [],
      uv = [],
      col = [],
      idx: number[] = []
    let base = 0

    for (const side of [-1, 1]) {
      const runs = []
      let cur = null
      for (let r = 0; r <= n; r++) {
        const i = r % n
        const ix = this._ci(i, side)
        if (this.corr.skip[ix] || this.corr.tail[ix] < OUTER + 1.5) {
          cur = null
          continue
        }
        if (!cur) runs.push((cur = []))
        cur.push(i)
      }
      for (const run of runs) {
        if (run.length < 3) continue
        const b0 = base
        for (const i of run) {
          const sm = c.samples[i]
          const ix = this._ci(i, side)
          const macro = seamlessFbm(
            (((sm.position.x * 0.008) % 1) + 1) % 1,
            (((sm.position.z * 0.008) % 1) + 1) % 1,
            { freq: 5, octaves: 3, seed: 617 },
          )
          for (let cix = 0; cix < COLS; cix++) {
            const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
            const lat = side * (this.corr.barrier[ix] + lerp(INNER, OUTER, t))
            _v.copy(sm.position).addScaledVector(sm.right, lat)
            _v.y = this._vergeY(i, side, lat) + 0.035
            pos.push(_v.x, _v.y, _v.z)
            uv.push(lat / 4, sm.s / 4)
            const edge = 1 - Math.abs(t - 0.5) * 2
            const sh = (0.72 + macro * 0.44) * lerp(0.82, 1.06, edge)
            col.push(sh * 1.02, sh, sh * 0.97)
          }
        }
        appendGridIndices(idx, run.length, COLS, b0)
        base += run.length * COLS
      }
    }

    const g = ribbonGeometry(pos, uv, col, idx)

    const maps = tiledMaps('env/serviceMaps', () =>
      asphalt.create(trackAsphalt.service),
    )
    const mat = assets.material(
      'env/serviceRoad',
      () =>
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(maps),
          vertexColors: true,
          color: 0xa8a49c,
          roughness: 1,
          metalness: 0,
          envMapIntensity: 0.4,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
          dithering: true,
        }),
    )
    const mesh = new THREE.Mesh(g, mat)
    mesh.name = 'ServiceRoad'
    mesh.receiveShadow = true
    return mesh
  },
  _buildRunOffPaint(this: Environment): THREE.Group {
    const c = this.circuit
    const n = c.samples.length
    const group = new THREE.Group()
    group.name = 'RunOffPaint'
    const hw = c.halfWidth
    const rng = makeRng(hashSeed('runoff-paint'))

    const spots: { i: number; side: number }[] = []
    for (let i = 0; i < n; i += 3) {
      const k = Math.abs(c.samples[i].curvature)
      const ahead = Math.abs(c.samples[(i + 30) % n].curvature)
      if (k < 0.0032 || ahead > k * 0.75) continue
      const side = c.samples[i].curvature > 0 ? 1 : -1
      const ix = this._ci(i, side)
      if (this.corr.skip[ix] || this.corr.runoff[ix] < 9.5) continue
      if (spots.length && Math.abs(i - spots[spots.length - 1].i) < 45) continue
      spots.push({ i, side })
    }

    const byTex = new Map<string, PaintBucket>()
    for (const spot of spots) {
      const sp = SPONSORS[Math.floor(rng() * SPONSORS.length)]
      const key = `env/paint-${sp.n}`
      let bucket = byTex.get(key)
      if (!bucket)
        byTex.set(key, (bucket = { sp, pos: [], uv: [], idx: [], base: 0 }))

      const ROWS = 10
      const LEN = 26 // metres of wordmark along s
      const step = LEN / (ROWS - 1)
      const inner = hw + 4.5,
        outer = hw + 4.5 + 6.5
      const b0 = bucket.base
      for (let r = 0; r < ROWS; r++) {
        const s = c.wrapS(spot.i * c.step - LEN * 0.5 + r * step)
        const sm = c.sampleAt(s)
        const t = r / (ROWS - 1)
        for (let k = 0; k < 2; k++) {
          const lat = spot.side * (k ? outer : inner)
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat) + 0.012
          bucket.pos.push(_v.x, _v.y, _v.z)
          // u must flip on the left-hand apron or the lettering is mirrored.
          bucket.uv.push(spot.side > 0 ? t : 1 - t, k ? 0 : 1)
        }
      }
      appendGridIndices(bucket.idx, ROWS, 2, b0, spot.side < 0)
      bucket.base += ROWS * 2
    }

    for (const [key, b] of byTex) {
      if (!b.idx.length) continue
      const g = stripGeometry(b.pos, b.uv, b.idx)
      const mat = assets.material(
        `${key}-mat`,
        () =>
          new THREE.MeshStandardMaterial({
            map: trackPaintTexture(key, b.sp),
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            roughness: 0.72,
            metalness: 0,
            envMapIntensity: 0.4,
            opacity: 0.86,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
          }),
      )
      const mesh = new THREE.Mesh(g, mat)
      mesh.renderOrder = 1
      group.add(mesh)
    }
    return group
  },
}
