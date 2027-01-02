/** Corridor bounds, layout offsets and terrain height field sampling. */
import * as THREE from 'three'
import { GRANDSTAND_WIDTH } from 'tinker-share/models/environments/trackside/grandstandModule'
import { seamlessFbm, createFbm } from 'tinker-share/lib/textures/noise'
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { boundsOfXZ } from 'tinker-share/lib/bounds'
import {
  type EnvironmentCircuitNearest,
  type EnvironmentCircuitSample,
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
import { UP, VERGE, crossSlope, vergeDroop } from '../../circuit/layout'
import { emptySample } from '../../circuit/sample'
import type { Environment } from '../environment'
import type { VehicleGroundSample } from '../ground'
import { pitLayout, pitSurfaceY, pitDepth, pitWidth } from './pitlane'
import { SURROUND_STEPS } from './terrainTopology'
import { FAR_TERRAIN_REACH, _siteProbe } from './terrainShared'
import { sampleTerrainHeight } from './terrainMesh'

const valleyNoise = createFbm({ freq: 4, octaves: 4, seed: 555 })
const ridgeNoise = createFbm({ freq: 5, octaves: 4, seed: 217 })
// Leave the runoff, verge and service-road shelf tied to the circuit.
const SITE_GRADE_START = 72
const SITE_GRADE_RUN = 135
const SITE_GRADE_TARGET = 0.045
const drivingSample = emptySample()
const terrainSample = emptySample()
const _surfaceRay = new THREE.Raycaster()
const _surfaceRayOrigin = new THREE.Vector3()
const _surfaceRayDown = new THREE.Vector3(0, -1, 0)
const _surfaceHits: THREE.Intersection[] = []

export const terrainFieldPart = {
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
    let minY = Infinity
    let maxY = -Infinity
    for (const { position } of this.circuit.samples) {
      minY = Math.min(minY, position.y)
      maxY = Math.max(maxY, position.y)
    }
    this.elevationRange = maxY - minY
    this.trackBox = { minX, maxX, minZ, maxZ }
    this.bounds = this.circuit.getCoreBounds()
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
      const r = this.rngFor(`corner-${k}`)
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

    const { start, length } = pitLayout(c)
    this.pitFrom = c.wrapS(start)
    this.pitTo = c.wrapS(start + length)
    const inPit = (s: number): boolean =>
      this.pitFrom < this.pitTo
        ? s >= this.pitFrom && s <= this.pitTo
        : s >= this.pitFrom || s <= this.pitTo

    const isStreet = !!c.track?.street || c.track?.category === 'city'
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
    const grid = new Map<number, number[]>()
    const cellKey = (gx: number, gz: number) => (gx + 32768) * 65536 + (gz + 32768)
    for (let i = 0; i < n; i++) {
      const p = c.samples[i].position
      const key = cellKey(Math.floor(p.x / cell), Math.floor(p.z / cell))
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
          limit = Math.min(
            limit,
            Math.max(minBarrier, (1 / Math.abs(k)) * 0.82),
          )
        }
        const nx = sm.right.x * side
        const nz = sm.right.z * side
        for (let gx = cx - reach; gx <= cx + reach; gx++) {
          for (let gz = cz - reach; gz <= cz + reach; gz++) {
            const bucket = grid.get(cellKey(gx, gz))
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
    let capSmooth: Float32Array = new Float32Array(cap)
    let capTmp: Float32Array = new Float32Array(capSmooth.length)
    for (let p = 0; p < 12; p++) {
      for (let i = 0; i < n; i++) {
        for (let s = 0; s < 2; s++) {
          const ix = i * 2 + s
          const a = capSmooth[((i - 1 + n) % n) * 2 + s]
          const b = capSmooth[((i + 1) % n) * 2 + s]
          capTmp[ix] = Math.min(cap[ix], capSmooth[ix] * 0.5 + (a + b) * 0.25)
        }
      }
      const swap = capSmooth
      capSmooth = capTmp
      capTmp = swap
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
        carve[ix] = skip[ix]
          ? hw + 34
          : Math.max(barrier[ix] + tail[ix], barrier[ix] + 14)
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
    // Carry the cut past the shifted pit fence so terrain triangles cannot
    // climb back through the shelf between grid vertices.
    for (let i = 0; i < n; i++) {
      const ix = this._ci(i, -1)
      const shelf = this._outerBarrierWidth(i, -1)
      const shift = shelf - barrier[ix]
      if (shift > 0)
        carve[ix] = Math.max(carve[ix], shelf + tail[ix] + Math.min(shift, 9))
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

    const { taper: pitTaper } = pitLayout(c)
    const depth = lateral < 0 ? pitDepth(c, s) : -pitTaper
    const pit = depth > -pitTaper
    const pavement = pit ? hw + pitWidth(depth, pitTaper) : 0
    if (pit && a <= pavement) {
      out.height = pitSurfaceY(this, sm, lateral)
      return
    }

    const side = Math.sign(lateral)
    const row = sm.s / c.step
    const i = c.sampleIndex(s)
    const next = (i + 1) % this.corr.n
    const from = this._ci(i, side)
    const to = this._ci(next, side)
    const t = row - Math.floor(row)
    const { runoff, tail, gravel } = this.corr
    const width = lerp(runoff[from], runoff[to], t)
    const inner = Math.max(hw + 1.15 + width, pavement)
    const shelf = lerp(
      this._outerBarrierWidth(i, side),
      this._outerBarrierWidth(next, side),
      t,
    )
    const outer = shelf + lerp(tail[from], tail[to], t)
    const gravelMask =
      lerp(gravel[from], gravel[to], t) *
      smoothstep(0.3, 0.52, (a - hw - 1.15) / width)
    const isStreet = !!c.track?.street || c.track?.category === 'city'
    out.grass = isStreet ? 0 : smoothstep(inner - 0.25, inner + 0.25, a)
    out.gravel = isStreet
      ? 0
      : smoothstep(0.42, 0.58, gravelMask) * (1 - out.grass)
    if (a > inner) {
      const drop = clamp((a - inner) / Math.max(0.5, outer - inner), 0, 1)
      out.height -= 0.015 * out.grass + VERGE_DROP * drop ** 3
    }
    if (pit && a >= inner && a < shelf) {
      const blend = smoothstep(inner - 1, inner, pavement)
      const fade = 1 - (a - inner) / Math.max(0.5, shelf - inner)
      out.height = lerp(
        out.height,
        pitSurfaceY(this, sm, lateral),
        blend * clamp(fade, 0, 1),
      )
    }
    const blendStart = Math.max(shelf, outer - 3)
    if (a > blendStart) {
      const x = sm.position.x + sm.right.x * lateral
      const z = sm.position.z + sm.right.z * lateral
      out.height = lerp(
        out.height,
        this.terrainHeightAt(x, z),
        smoothstep(blendStart, outer, a),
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
    const elevations = this.circuit.samples
      .map(({ position }) => position.y)
      .sort((a, b) => a - b)
    const siteLevel = elevations[Math.floor(elevations.length / 2)]
    let y = new Float32Array(nx * nz)
    const d = new Float32Array(nx * nz)
    const blend = new Float64Array(nx * nz)
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const near = this.circuit.nearest(
          _v.set(x0 + i * step, 0, z0 + j * step),
        )
        const roadHeight = this.circuit.sampleAt(near.s, terrainSample).position
          .y
        const k = j * nx + i
        const distance = Math.abs(near.lateral)
        d[k] = distance
        // Smoothstep's peak slope is 1.5 times its average. Give larger
        // elevation changes a longer approach to the common site level.
        const run = Math.max(
          SITE_GRADE_RUN,
          (1.5 * Math.abs(siteLevel - roadHeight)) / SITE_GRADE_TARGET,
        )
        y[k] = lerp(
          roadHeight,
          siteLevel,
          smoothstep(SITE_GRADE_START, SITE_GRADE_START + run, distance),
        )
        blend[k] = 0.7 * smoothstep(42, 96, distance)
      }
    }
    // Diffuse the boundary between neighbouring stretches of road at different
    // elevations. Keep samples close to the centreline anchored.
    let next = y.slice()
    for (let pass = 0; pass < 16; pass++) {
      for (let j = 1; j < nz - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const k = j * nx + i
          const mean = (y[k - 1] + y[k + 1] + y[k - nx] + y[k + nx]) * 0.25
          next[k] = lerp(y[k], mean, blend[k])
        }
      }
      const previous = y
      y = next
      next = previous
    }
    this._field = { x0, z0, step, nx, nz, y, d }
  },
  _inStructure(this: Environment, x: number, z: number, margin = 0): boolean {
    for (const lot of this.accessBounds) {
      if (
        x >= lot.min.x - margin &&
        x <= lot.max.x + margin &&
        z >= lot.min.z - margin &&
        z <= lot.max.z + margin
      )
        return true
    }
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
    const broad = valleyNoise(u1, v1) - 0.5
    const ridge = 1 - Math.abs(ridgeNoise(u2, v2) * 2 - 1)
    const relief = smoothstep(5, 65, this.elevationRange)
    const edge = smoothstep(this.radius * 0.78, this.radius * 1.55, dist)
    return broad * lerp(5, 30, relief) + ridge * lerp(1, 14, relief) * edge
  },
  terrainHeightAt(this: Environment, x: number, z: number): number {
    if (this.terrain) return sampleTerrainHeight(this.terrain, x, z)
    return this._analyticHeight(this._sampleField(x, z), x, z)
  },
  /** Highest visible ground surface at (x, z), accounting for verge and service road above the carved terrain grid. */
  surfaceHeightAt(
    this: Environment,
    x: number,
    z: number,
    refY?: number,
  ): number {
    let y = this.terrainHeightAt(x, z)
    if (!this._surfaceMeshes.length) return y
    const top = refY !== undefined ? refY + 5 : y + 5
    _surfaceRay.set(_surfaceRayOrigin.set(x, top, z), _surfaceRayDown)
    _surfaceRay.near = 0
    _surfaceRay.far = refY !== undefined ? 20 : 12
    _surfaceHits.length = 0
    _surfaceRay.intersectObjects(this._surfaceMeshes, false, _surfaceHits)
    for (let i = 0; i < _surfaceHits.length; i++) {
      const hy = _surfaceHits[i].point.y
      if (hy > y) y = hy
    }
    return y
  },
  terrainSlopeAt(this: Environment, x: number, z: number, span = 2): number {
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
    nearest?: EnvironmentCircuitNearest,
  ): number {
    const fieldY = f.y - CARVE_DEPTH
    // Keep the whole infield and the near exterior free of procedural hills.
    // The distant exterior blends back into the natural terrain.
    const relief =
      f.d > 240 && !this.infield(x, z) ? smoothstep(240, 480, f.d) : 0
    const ground =
      relief > 0 ? fieldY + relief * (this._relief(x, z) + CARVE_DEPTH) : fieldY
    if (f.d >= 150) return ground
    const near = nearest ?? this.circuit.nearest(_v.set(x, 0, z))
    const side = near.lateral < 0 ? -1 : 1
    const i = this.circuit.sampleIndex(near.s)
    const outer = this.corr.carve[this._ci(i, side)]
    const a = Math.abs(near.lateral)
    const sm = this.circuit.sampleAt(near.s, terrainSample)
    const carved = this._edgeY(sm, side * Math.min(a, outer)) - CARVE_DEPTH
    // Fade out the nearest road before switching to the continuous field.
    const blend = smoothstep(outer, 150, f.d)
    return lerp(
      carved,
      ground,
      Math.max(
        smoothstep(115, 150, f.d),
        blend * smoothstep(outer, outer + 36, a),
      ),
    )
  },
  _axis(
    this: Environment,
    minV: number,
    maxV: number,
    trackMin: number,
    trackMax: number,
  ): number[] {
    const roadGridStep = this.circuit.track?.street ? 6 : 7
    const margin = 120
    // Sample the distant hills more sparsely than the track.
    const axis: number[] = []
    const step = FAR_TERRAIN_REACH / SURROUND_STEPS
    for (let i = SURROUND_STEPS; i > 0; i--) axis.push(minV - i * step)
    let i = 0
    for (let v = minV; v < maxV; v += roadGridStep) {
      if (i % 2 === 0 || (v >= trackMin - margin && v <= trackMax + margin)) {
        axis.push(v)
      }
      i++
    }
    for (let i = 0; i <= SURROUND_STEPS; i++) axis.push(maxV + i * step)
    return axis
  },
}
