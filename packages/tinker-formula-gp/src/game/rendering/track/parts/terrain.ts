/**
 * Terrain, run-off, verge and service road: the ground the circuit sits on.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { GRANDSTAND_WIDTH } from 'tinker-share/models/environments/trackside/grandstandModule'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { trackAsphalt } from '../../textures/surfaceOptions'
import { grassGround } from 'tinker-share/textures/terrain/grassGround'
import { gravel } from 'tinker-share/textures/terrain/gravel'
import {
  makeRng,
  hashSeed,
  seamlessFbm,
  ridged,
} from 'tinker-share/lib/textures/noise'
import {
  mapsToMaterial,
  setRepeat,
  cloneMaps,
} from 'tinker-share/lib/textures/surface'

import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import {
  type CorridorInfo,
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
import { UP, VERGE } from '../circuit/layout'

import { turfGrade } from 'tinker-share/shaders/surfaces/turfGrade'
import { SPONSORS, trackPaintTexture } from '../environment/textures'
import type { Environment } from '../environment'
import type { VehicleGroundSample } from '../../../car/vehicle'
import { laneLength, pitStart, pitSurfaceY } from './pitlane'

const drivingSample = {
  s: 0,
  position: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  right: new THREE.Vector3(),
  up: new THREE.Vector3(),
  curvature: 0,
  banking: 0,
  racing: 0,
  width: 0,
  corner: -1,
}

export interface TerrainGrid {
  mesh: THREE.Mesh
  x: number[]
  z: number[]
}

function grassGroundMaps() {
  return assets.maps('env/grassGroundMaps', () =>
    grassGround.create({ anisotropy: 8 }),
  )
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
   * Quaternion for a trackside object that must face the racing surface.
   * Right-handed on both sides — see the header note.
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
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity,
      sumY = 0
    for (const s of this.circuit.samples) {
      minX = Math.min(minX, s.position.x)
      maxX = Math.max(maxX, s.position.x)
      minZ = Math.min(minZ, s.position.z)
      maxZ = Math.max(maxZ, s.position.z)
      sumY += s.position.y
    }
    this.trackBox = { minX, maxX, minZ, maxZ }
    this.meanY = sumY / this.circuit.samples.length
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
        const room = corner ? corner.room : 1
        const br = breathe[i] * (outside ? room : 1)
        runoff[ix] = (outside ? 4.2 + 21 * sev * sev : 3.4 + 2.5 * sev) * br
        margin[ix] =
          (outside ? 3.0 + 5.5 * (1 - sev) : 5.0 + 3.0 * (1 - sev)) *
          (2 - clamp(br, 0.6, 1.4))
        gravelA[ix] =
          outside && corner && corner.gravel ? smoothstep(0.18, 0.55, sev) : 0
        // Paved apron: only where the corner is a paved one, and it reaches
        // as far as the run-off.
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
    smooth(runoff, 22)
    smooth(margin, 22)
    smooth(gravelA, 10)
    smooth(paintA, 8)

    const barrier = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) {
      for (const side of [-1, 1]) {
        const ix = this._ci(i, side)
        barrier[ix] = hw + 1.15 + runoff[ix] + margin[ix]
        tail[ix] = skip[ix] ? 0.5 : VERGE_TAIL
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
  corridorAt(this: Environment, s: number, side: number): CorridorInfo {
    const ix = this._ci(this.circuit.sampleIndex(s), side)
    const c = this.corr
    return {
      runoff: c.runoff[ix],
      margin: c.margin[ix],
      barrier: c.barrier[ix],
      tail: c.tail[ix],
      type: c.type[ix],
    }
  },
  _apron(this: Environment, ck: number): number {
    return clamp(ck / 16, 0, 1) * 0.5 + clamp((ck - 16) / 28, 0, 1) * 1.15
  },
  /**
   * Ground height at a lateral offset from a sample. Matches
   * `circuit._buildRoad` exactly out to the verge (±(hw + 1.1)) and continues
   * smoothly beyond — that is what glues run-off and barriers to the road.
   */

  _edgeY(this: Environment, sm: EnvironmentCircuitSample, lat: number): number {
    const hw = this.circuit.halfWidth
    const a = Math.abs(lat)
    const clamped = Math.min(a, hw + 1.1)
    const sgn = lat < 0 ? -1 : 1
    const camber = -(clamped / hw) * 0.1 + sm.banking * sgn * clamped * 0.5
    const verge = 0.09 * clamp((a - hw) / 1.1, 0, 1)
    return (
      sm.position.y + camber - verge - this._apron(Math.max(0, a - (hw + 1.1)))
    )
  },
  _vergeY(this: Environment, i: number, side: number, lat: number): number {
    const ix = this._ci(i, side)
    const sm = this.circuit.samples[i]
    const inner = this.circuit.halfWidth + 1.15 + this.corr.runoff[ix]
    const outer = this.corr.barrier[ix] + this.corr.tail[ix]
    const t = clamp(
      (Math.abs(lat) - inner) / Math.max(0.5, outer - inner),
      0,
      1,
    )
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
      const shoulder = clamp((a - hw) / VERGE, 0, 1)
      out.height =
        sm.position.y +
        sm.banking * lateral * 0.5 -
        (a / hw) * 0.1 -
        (VERGE / 22) * 0.85 * shoulder -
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
   * Coarse (30 m) field of track-influenced elevation + distance to the track,
   * so the fine terrain grid needs only a handful of `circuit.nearest` calls.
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
    const far = clamp(
      (Math.hypot(x - this.centre.x, z - this.centre.z) - this.radius * 0.85) /
        950,
      0,
      1,
    )
    const u1 = (((x * 0.00055 + 8) % 1) + 1) % 1,
      v1 = (((z * 0.00055 + 3) % 1) + 1) % 1
    const u2 = (((x * 0.0019 + 2) % 1) + 1) % 1,
      v2 = (((z * 0.0019 + 5) % 1) + 1) % 1
    const broad = seamlessFbm(u1, v1, { freq: 4, octaves: 4, seed: 555 }) - 0.5
    const ridge = ridged(u2, v2, { freq: 5, octaves: 4, seed: 217 })
    return (
      broad * (24 + 240 * far * far) + ridge * (7 + 60 * far * far) - far * 5
    )
  },
  terrainHeightAt(this: Environment, x: number, z: number): number {
    const f = this._sampleField(x, z)
    if (f.d < 150)
      return this._carvedHeight(this.circuit.nearest(_v.set(x, 0, z)), x, z)
    if (this.terrain) return sampleTerrainHeight(this.terrain, x, z)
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
    const CORE = 13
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
    const idx = []

    let pi = 0,
      ui = 0,
      ci = 0
    for (let j = 0; j < nz; j++) {
      const z = az[j]
      for (let i = 0; i < nx; i++) {
        const x = ax[i]
        const f = this._sampleField(x, z)
        let y
        if (f.d < 150)
          y = this._carvedHeight(this.circuit.nearest(_v.set(x, 0, z)), x, z)
        else {
          const blend = clamp((f.d - 150) / 260, 0, 1)
          y = lerp(f.y - CARVE_DEPTH, f.y + this._relief(x, z), blend * blend)
        }
        pos[pi++] = x
        pos[pi++] = y
        pos[pi++] = z
        uv[ui++] = x / 3
        uv[ui++] = z / 3

        const wild = clamp((f.d - 90) / 340, 0, 1)
        const far = clamp((f.d - 750) / 2400, 0, 1)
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
        // Vertex colour now carries VALUE ONLY; hue and saturation belong to
        // the turf shader.
        const shade =
          (0.62 + patch * 0.48) * (0.8 + patch2 * 0.42) * (0.9 + patch3 * 0.18)
        const v = shade * lerp(0.96, 1.12, wild)
        const warm = lerp(1.0, 1.06, wild)
        // The far field only loses contrast; the aerial-perspective pass in the
        // shader takes the rest.
        col[ci++] = lerp(v * warm, v * 0.86 + 0.13, far)
        col[ci++] = lerp(v, v * 0.86 + 0.13, far)
        col[ci++] = lerp(v * 0.97, v * 0.86 + 0.14, far)
      }
    }
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i,
          bb = a + 1,
          c = a + nx,
          d = c + 1
        idx.push(a, c, bb, bb, c, d)
      }
    }

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setIndex(idx)
    g.computeVertexNormals()

    const mat = assets.material('env/grass', () =>
      turfGrade.apply(
        new THREE.MeshStandardMaterial({
          ...grassGroundMaps(),
          vertexColors: true,
          roughness: 1,
          metalness: 0,
          envMapIntensity: 0.5,
          dithering: true,
        }),
        {
          key: 'field',
          albedoRetention: 0.8,
          shadow: 0x252c22,
          mid: 0x414b3b,
          dry: 0x6c6f58,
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
      idx = []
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
          // Columns must run in order of increasing SIGNED lateral for the
          // ground-ribbon winding rule (right x tangent = +up) to hold.
          const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
          const tt = Math.pow(t, 1.35)
          const lat = side * (hw + 1.15 + tt * w)
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat)
          pos.push(_v.x, _v.y, _v.z)
          uv.push(lat / 4, (r * c.step) / 4)

          /**
           * COMMIT TO ONE MATERIAL. `gAmt` is low-pass filtered ten times along
           * the arc, so a gravel corner fades in over a hundred metres, and
           * every
           * metre of that fade rendered as a 50/50 mix of blue-grey asphalt
           * aggregate and warm beige gravel — two uncorrelated high-frequency
           * noises interleaved at pixel scale. The mean is a reasonable warm
           * grey
           * (measured 96,91,84); the VARIANCE is what reads as pixel dirt.
           */
          const gravelHere = gAmt * smoothstep(0.3, 0.52, tt)
          const paintHere =
            Math.abs(pAmt) *
            (1 - smoothstep(3.4, 6.2, tt * w)) *
            (1 - gravelHere)
          const scuff =
            (1 - smoothstep(0.2, 1.3, tt * w)) * (0.55 + 0.45 * macro)
          blend.push(gravelHere, paintHere, pAmt < 0 ? 1 : 0, scuff)
          /**
           * ASTROTURF. Every modern circuit runs a 0.5-1 m synthetic green strip
           * immediately outboard of the kerb; its absence is why the tarmac met
           * the run-off as a drawn line. It lives here because this ribbon owns
           * the first metre outboard.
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
      for (let r = 0; r < rows - 1; r++) {
        for (let cix = 0; cix < COLS - 1; cix++) {
          const a = base + r * COLS + cix,
            bb = a + 1,
            d = a + COLS,
            e = d + 1
          idx.push(a, bb, d, bb, e, d)
        }
      }
      base += rows * COLS
    }

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setAttribute('aBlend', new THREE.Float32BufferAttribute(blend, 4))
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1))
    g.setIndex(idx)
    g.computeVertexNormals()

    const asphaltMaps = assets.get('env/runoffMaps', () =>
      setRepeat(cloneMaps(asphalt.create(trackAsphalt.runoff)), 1, 1),
    )
    const gravelMaps = assets.get('env/gravelMaps', () =>
      setRepeat(cloneMaps(gravel.create({})), 1, 1),
    )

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
        // Run-off paint: dust, tyre rubber and two winters of UV. 0x37a04c was
        // a
        // display colour that vanished in the sun.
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
  float gv = smoothstep( 0.42, 0.58, vBlend.x );
  vec3 gcol = texture2D( uGravelMap, vMapUv * ${K} ).rgb;
  gcol *= 0.90 + 0.34 * texture2D( uGravelMap, vMapUv * 0.29 ).g;
  /**
   * THE GRAVEL TRAP HAS TO SURVIVE ITS OWN MIP CHAIN. At 1.5 m worldSize the
   * aggregate is gone by ~40 m and the trap renders as the flat untextured beige
   * band logged against wide. The cure is structure at a wavelength the mip
   * chain cannot reach: 25 m tonal blotches and drag ruts, sampled at a tiny
   * uv scale so they are MAGNIFIED, never minified.
   *
   * Ruts run OUTWARD from the track, i.e. along lateral, i.e. along u — hence
   * the 30:1 anisotropic scale.
   */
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
   * Mown grass verge from the run-off edge out past the barrier. Shares
   * `_edgeY` with its neighbours and lands 2 cm proud of the terrain grid.
   */

  _buildVerge(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const COLS = 6
    const pos = [],
      uv = [],
      col = [],
      idx = []
    let base = 0

    for (const side of [-1, 1]) {
      const rows = n + 1
      for (let r = 0; r < rows; r++) {
        const i = r % n
        const sm = c.samples[i]
        const ix = this._ci(i, side)
        const inner = hw + 1.15 + this.corr.runoff[ix]
        const outer = this.corr.barrier[ix] + this.corr.tail[ix]
        // Mown in 41 m bands, so the stripe flips reflectance every 40 m — what
        // a broadcast camera picks up.
        const stripe = 0.965 + 0.07 * (Math.floor(sm.s / 41) % 2)
        const macro = seamlessFbm(
          (((sm.position.x * 0.011) % 1) + 1) % 1,
          (((sm.position.z * 0.011) % 1) + 1) % 1,
          { freq: 6, octaves: 3, seed: 211 },
        )
        // The verge must not end at exactly `barrier + tail` for the whole lap:
        // a hard tonal cut with no terrain underneath in an irregular fringe.
        // The
        // fray only ever eats inward, so it can never cross the barrier.
        const fray =
          0.55 +
          2.5 *
            seamlessFbm(
              (((sm.position.x * 0.028) % 1) + 1) % 1,
              (((sm.position.z * 0.028) % 1) + 1) % 1,
              { freq: 11, octaves: 2, seed: 823 },
            )
        for (let cix = 0; cix < COLS; cix++) {
          const t = side < 0 ? 1 - cix / (COLS - 1) : cix / (COLS - 1)
          const lat =
            side * (lerp(inner, outer, t) - fray * smoothstep(0.62, 1.0, t))
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat) - 0.015 - VERGE_DROP * t * t * t
          pos.push(_v.x, _v.y, _v.z)
          uv.push(lat / 3, sm.s / 3)
          const dirt = 1 - smoothstep(0.0, 0.11, t)
          const shadowed = smoothstep(0.62, 1.0, t)
          // Matched to the open field's own vertex-colour mean (~0.86). The
          // verge used to sit ~13 % brighter, which put a hard bright band along
          // the track.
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
      for (let r = 0; r < rows - 1; r++) {
        for (let cix = 0; cix < COLS - 1; cix++) {
          const a = base + r * COLS + cix,
            bb = a + 1,
            d = a + COLS,
            e = d + 1
          idx.push(a, bb, d, bb, e, d)
        }
      }
      base += rows * COLS
    }

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    g.computeVertexNormals()

    const mat = assets.material('env/verge', () =>
      turfGrade.apply(
        new THREE.MeshStandardMaterial({
          ...grassGroundMaps(),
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
          shadow: 0x232b22,
          mid: 0x404b3b,
          dry: 0x6a6e57,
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
      idx = []
    let base = 0

    for (const side of [-1, 1]) {
      const runs = []
      let cur = null
      for (let r = 0; r <= n; r++) {
        const i = r % n
        if (this.corr.skip[this._ci(i, side)]) {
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
        for (let r = 0; r < run.length - 1; r++) {
          for (let cix = 0; cix < COLS - 1; cix++) {
            const a = b0 + r * COLS + cix,
              bb = a + 1,
              d = a + COLS,
              e = d + 1
            idx.push(a, bb, d, bb, e, d)
          }
        }
        base += run.length * COLS
      }
    }

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    g.computeVertexNormals()

    const maps = assets.get('env/serviceMaps', () =>
      setRepeat(cloneMaps(asphalt.create(trackAsphalt.service)), 1, 1),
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
          // u must flip on the left-hand apron, or it gets mirror-image
          // lettering.
          bucket.uv.push(spot.side > 0 ? t : 1 - t, k ? 0 : 1)
        }
      }
      for (let r = 0; r < ROWS - 1; r++) {
        const a = b0 + r * 2,
          bb = a + 1,
          d = a + 2,
          e = d + 1
        if (spot.side > 0) bucket.idx.push(a, bb, d, bb, e, d)
        else bucket.idx.push(a, d, bb, bb, d, e)
      }
      bucket.base += ROWS * 2
    }

    for (const [key, b] of byTex) {
      if (!b.idx.length) continue
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2))
      g.setIndex(b.idx)
      g.computeVertexNormals()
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
