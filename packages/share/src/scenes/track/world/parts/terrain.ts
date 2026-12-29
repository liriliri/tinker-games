/** Terrain, run-off, verge and service road around the circuit. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { GRANDSTAND_WIDTH } from 'tinker-share/models/environments/trackside/grandstandModule'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import runoffReliefGLSL from '../../shaders/runoffRelief.glsl?raw'
import shoulderJoinGLSL from '../../shaders/shoulderJoin.glsl?raw'
import { trackAsphalt } from '../../textures/surfaceOptions'
import { gravel } from 'tinker-share/textures/terrain/gravel'
import { turf } from 'tinker-share/textures/terrain/turf'
import { hashSeed, seamlessFbm, ridged } from 'tinker-share/lib/textures/noise'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'

import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import {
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
import { UP, VERGE, crossSlope, vergeDroop } from '../../circuit/layout'
import { appendGridIndices, ribbonGeometry, stripGeometry } from '../geometry'
import { tiledMaps } from '../materials'
import { emptySample } from '../../circuit/sample'
import { boundsOfXZ } from 'tinker-share/lib/bounds'

import { turfGrade } from 'tinker-share/shaders/surfaces/turfGrade'
import { SPONSORS, trackPaintTexture } from '../environment/textures'
import type { Environment } from '../environment'
import type { VehicleGroundSample } from '../ground'
import {
  laneLength,
  pitStart,
  pitSurfaceY,
  pitDepth,
  pitWidth,
  pitTaper,
} from './pitlane'

const drivingSample = emptySample()
const terrainSample = emptySample()
const rowSample = emptySample()

function cornerRows(env: Environment, side: number): number[] {
  const c = env.circuit
  const n = c.samples.length
  const rows: number[] = []
  for (let i = 0; i < n; i++) {
    const a = c.samples[i]
    const b = c.samples[(i + 1) % n]
    const ix = env._ci(i, side)
    const outerLat = env.corr.barrier[ix] + env.corr.tail[ix]
    const k = Math.max(Math.abs(a.curvature), Math.abs(b.curvature))
    const outside = Math.sign(a.curvature + b.curvature) !== side
    const arc = c.step * (outside ? 1 + k * outerLat : 1)
    const turn = Math.acos(clamp(a.right.dot(b.right), -1, 1))
    const segs =
      c.compactMesh || (turn < 0.02 && (!outside || arc <= 2.4))
        ? 1
        : clamp(Math.ceil(Math.max(arc / 1.4, turn / 0.03)), 1, 6)
    for (let s = 0; s < segs; s++) rows.push(i + s / segs)
  }
  rows.push(n)
  return rows
}
const _siteProbe = new THREE.Vector3()
const _surfaceRay = new THREE.Raycaster()
const _surfaceRayOrigin = new THREE.Vector3()
const _surfaceRayDown = new THREE.Vector3(0, -1, 0)
const _surfaceHits: THREE.Intersection[] = []

// Reduce the yellow-green cast of the photo, including the runoff fringe.
const TURF_ALBEDO_TRIM = 0x8587a2
const PREVIEW_BERM = { innerToe: 8, crest: 18, outerToe: 36, height: 7 }

export const FIELD_PITCH = 158
// Linear multipliers compensate for the green turf map beneath the vertex tint.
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

function turfMaps() {
  return assets.maps('env/turfMaps', () => turf.create({ anisotropy: 8 }))
}

// Keep the diffuse response to sky and floodlights while suppressing the
// polished-looking specular lobe on soil, stone and short grass.
function matteTurf(material: THREE.MeshStandardMaterial) {
  chainCompile(material, 'matte-turf-detail', (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float turfDetailFade = 1.0 - smoothstep(16.0, 65.0, length(vTurfW - cameraPosition));
        if (turfDetailFade > 0.001) {
          vec3 tuftTex = texture2D(map, vMapUv * 2.35 + vec2(0.29, 0.47)).rgb;
          float tuftDetail = dot(tuftTex, vec3(0.26, 0.62, 0.12));
          // Break up the mown surface with small clumps and larger dry patches.
          float patchiness = turfNoise(vTurfW.xz * 0.64 + 8.3);
          float clumps = turfNoise(vTurfW.xz * 4.8 + 1.7);
          float dry = smoothstep(0.56, 0.88, patchiness * 0.62 + clumps * 0.38);
          vec3 straw = vec3(1.13, 0.97, 0.91);
          float blades = clamp((tuftDetail - 0.18) * 1.4, -0.14, 0.14);
          diffuseColor.rgb *= mix(vec3(1.0), straw, dry * turfDetailFade);
          diffuseColor.rgb *= 1.0 + turfDetailFade * (blades + (clumps - 0.5) * 0.14);
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.directSpecular *= 0.28;
        reflectedLight.indirectSpecular *= 0.32;`,
      )
  })
  return material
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

    this.pitFrom = c.wrapS(pitStart)
    this.pitTo = c.wrapS(pitStart + laneLength)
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
          limit = Math.min(
            limit,
            Math.max(minBarrier, (1 / Math.abs(k)) * 0.82),
          )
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

    const depth = lateral < 0 ? pitDepth(c.wrapS(s), c.length) : -pitTaper
    const pit = depth > -pitTaper
    const pavement = pit ? hw + pitWidth(depth) : 0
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
    out.grass = smoothstep(inner - 0.25, inner + 0.25, a)
    out.gravel = smoothstep(0.42, 0.58, gravelMask) * (1 - out.grass)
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
        // Banking belongs to the road, not to the surrounding valley.
        y[j * nx + i] = this.circuit.sampleAt(near.s, terrainSample).position.y
        d[j * nx + i] = Math.abs(near.lateral)
      }
    }
    // Diffuse the boundary between neighbouring stretches of road at different
    // elevations. Keep samples close to the centreline anchored.
    const next = y.slice()
    for (let pass = 0; pass < 16; pass++) {
      for (let j = 1; j < nz - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const k = j * nx + i
          const mean = (y[k - 1] + y[k + 1] + y[k - nx] + y[k + nx]) * 0.25
          next[k] = lerp(y[k], mean, 0.7 * smoothstep(10, 60, d[k]))
        }
      }
      y.set(next)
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
  ): number {
    const fieldY = f.y - CARVE_DEPTH
    const relief = smoothstep(100, 350, f.d)
    const ground =
      relief > 0 ? fieldY + relief * (this._relief(x, z) + CARVE_DEPTH) : fieldY
    if (f.d >= 150) return ground
    const near = this.circuit.nearest(_v.set(x, 0, z))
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
  _axis(this: Environment, minV: number, maxV: number): number[] {
    const roadGridStep = this.circuit.track?.street ? 6 : 9
    const CORE = this.circuit.compactMesh ? roadGridStep * 1.5 : roadGridStep
    const arr: number[] = []
    for (let v = minV; v <= maxV + CORE; v += CORE) arr.push(v)
    if (this.circuit.compactMesh) {
      const core = arr.filter((v) => v < maxV)
      // Three rows beyond the core form the toes and crest of the preview berm.
      const { innerToe, crest, outerToe } = PREVIEW_BERM
      const berm = [innerToe, crest, outerToe]
      const left = berm.map((offset) => minV - offset).reverse()
      const right = berm.map((offset) => maxV + offset)
      return [...left, ...core, maxV, ...right]
    }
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
        if (c.compactMesh) {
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
  _buildRunOff(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const hw = c.halfWidth
    const COLS = c.compactMesh ? 5 : 9
    const pos = [],
      uv = [],
      col = [],
      blend = [],
      edge = [],
      surfaceEdges = [],
      idx: number[] = []
    let base = 0

    for (const side of [-1, 1]) {
      const rowList = cornerRows(this, side)
      for (const r of rowList) {
        const i0 = Math.floor(r) % n
        const i1 = (i0 + 1) % n
        const f = r - Math.floor(r)
        const sm = f === 0 ? c.samples[i0] : c.sampleAt(r * c.step, rowSample)
        const ix0 = this._ci(i0, side)
        const ix1 = this._ci(i1, side)
        const w = lerp(this.corr.runoff[ix0], this.corr.runoff[ix1], f)
        const gAmt = lerp(this.corr.gravel[ix0], this.corr.gravel[ix1], f)
        const pAmt = lerp(this.corr.paint[ix0], this.corr.paint[ix1], f)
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

          // Keep the broad gravel footprint separate from the surface edge.
          // The shader resolves the actual stone boundary in metres.
          const gravelHere = gAmt * smoothstep(0.22, 0.62, tt)
          const paintHere =
            Math.abs(pAmt) *
            (1 - smoothstep(3.4, 6.2, tt * w)) *
            (1 - gravelHere)
          const scuff =
            (1 - smoothstep(0.2, 1.3, tt * w)) * (0.55 + 0.45 * macro)
          blend.push(gAmt, paintHere, pAmt < 0 ? 1 : 0, scuff)
          /**
           * Astroturf: a 0.5-1 m synthetic green strip immediately outboard of
           * the kerb, owned by this ribbon because it covers the first metre out.
           */
          const edgeM = tt * w
          surfaceEdges.push(edgeM, w - edgeM)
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
      appendGridIndices(idx, rowList.length, COLS, base)
      base += rowList.length * COLS
    }

    const g = ribbonGeometry(pos, uv, col, idx)
    g.setAttribute('aBlend', new THREE.Float32BufferAttribute(blend, 4))
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1))
    g.setAttribute(
      'aSurfaceEdges',
      new THREE.Float32BufferAttribute(surfaceEdges, 2),
    )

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
        shader.uniforms.uRunoffTurfMap = { value: turfMaps().map }
        shader.uniforms.uRunoffTurfTrim = {
          value: new THREE.Color(TURF_ALBEDO_TRIM),
        }
        // Run-off paint: dust, tyre rubber and two winters of UV, so the green is
        // muted rather than a bright display colour.
        shader.uniforms.uPaintA = { value: new THREE.Color(0x4a6b40) }
        shader.uniforms.uPaintB = { value: new THREE.Color(0x2f5580) }
        shader.uniforms.uAstro = { value: new THREE.Color(0x3f5c37) }
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec4 aBlend;\nattribute float aEdge;\nattribute vec2 aSurfaceEdges;\nvarying vec4 vBlend;\nvarying float vEdge;\nvarying vec2 vSurfaceEdges;',
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n\tvBlend = aBlend;\n\tvEdge = aEdge;\n\tvSurfaceEdges = aSurfaceEdges;',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform sampler2D uGravelMap;
uniform sampler2D uGravelNrm;
uniform sampler2D uRunoffTurfMap;
uniform vec3 uRunoffTurfTrim;
uniform vec3 uPaintA;
uniform vec3 uPaintB;
uniform vec3 uAstro;
varying vec4 vBlend;
varying float vEdge;
varying vec2 vSurfaceEdges;
${shoulderJoinGLSL}`,
          )
          .replace('void main() {', `${runoffReliefGLSL}\nvoid main() {`)
          .replace(
            '#include <map_fragment>',
            `// The road overlaps the first 0.45 m. Ease into the brighter, flatter apron beyond it.
float shoulderFade = smoothstep(0.45, 0.82, vSurfaceEdges.x);
float runoffGravel = 0.0;
float runoffTurf = 0.0;
vec2 gravelUv = vMapUv * ${K};
vec2 runoffTurfUv = vMapUv * (4.0 / 3.0);

vec2 pavedUv = vMapUv;
float chipShadow = 0.0;
float compaction = 0.0;
float runoffFringe = 0.0;
vec3 runoffFringeColor = vec3(0.0);
{
  float runoffWidth = vSurfaceEdges.x + vSurfaceEdges.y;
  float boundary = runoffWidth * (0.43 + (1.0 - vBlend.x) * 1.28);
  // Let sand drift between the exposed chips along an uneven edge.
  vec2 metres = vMapUv * 4.0;
  vec2 field = mat2(0.8, 0.6, -0.6, 0.8) * metres;
  float bed = texture2D(uGravelMap, field * 0.013).a;
  float pockets = texture2D(uGravelMap, metres * 0.083 + bed * 0.014).a;
  vec4 gravelSurface = texture2D(uGravelMap, gravelUv);
  float drift = shoulderVariation(metres.y * 0.15) - 0.5;
  float edge = vSurfaceEdges.x - boundary + drift * 0.32
             + (pockets - 0.6) * 0.22 + (gravelSurface.a - 0.58) * 0.095;
  float spread = mix(0.11, 0.27, bed);
  float gv = smoothstep(-spread, spread, edge);
  runoffGravel = gv;
  mat3 frame = getTangentFrame(-vViewPosition, normalize(vNormal), vMapUv);
  vec3 eye = transpose(frame) * normalize(vViewPosition);
  float nearField = (1.0 - smoothstep(4.0, 15.0, length(vViewPosition)))
                  * shoulderFade * smoothstep(0.0, 0.15, vSurfaceEdges.y);
  // Only the exposed chips cast micro-shadows. Fade their depth into the sand.
  float relief = nearField * (1.0 - gv);
  vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
  pavedUv += stoneOffset(pavedUv, eye, relief, dx, dy);
  #if NUM_DIR_LIGHTS > 0
    if (relief > 0.01) {
      vec3 sun = transpose(frame) * directionalLights[0].direction;
      chipShadow = relief * stoneShadow(pavedUv, sun, dx, dy);
    }
  #endif
  diffuseColor.rgb *= textureGrad(map, pavedUv, dx, dy).rgb;
  float dust = smoothstep(0.44, 0.82, 0.55 * bed + 0.45 * pockets);
  // Broken tyre scuffs wander along the shoulder and fade at both joins.
  vec2 tracks = vec2(vSurfaceEdges.x + drift * 0.52 + pockets * 0.05, metres.y);
  float rut = texture2D(uGravelMap, tracks * vec2(0.19, 0.009)).a;
  float wear = shoulderFade * smoothstep(0.0, 0.25, vSurfaceEdges.y);
  compaction = wear * smoothstep(0.55, 0.86, rut) * smoothstep(0.30, 0.72, bed);
  float pv = vBlend.y * ( 1.0 - smoothstep( 0.0, 0.3, gv ) ) * 0.88;
  vec3 paint = mix( uPaintA, uPaintB, vBlend.z );
  float luma = dot( diffuseColor.rgb, vec3( 0.333 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, paint * ( 0.62 + 1.9 * luma ), pv );
  // A finer scale keeps individual grains below the size of the apron stones.
  float sand = texture2D(uGravelMap, gravelUv * 4.0).a;
  vec3 sandColor = vec3(0.115, 0.111, 0.102) * (1.0 + (sand - 0.6) * 0.13);
  diffuseColor.rgb = mix(diffuseColor.rgb, sandColor, gv);
  // Fine chips collect in pockets. Use the displaced UVs so the two
  // grain sizes stay together as the camera moves.
  vec3 fineChips = textureGrad(map, pavedUv * 2.35, dFdx(vMapUv) * 2.35, dFdy(vMapUv) * 2.35).rgb;
  float fineCover = wear * (1.0 - pv) * smoothstep(0.50, 0.84, pockets);
  diffuseColor.rgb = mix(diffuseColor.rgb, fineChips, 0.32 * fineCover * (1.0 - gv));
  vec3 tint = mix(vec3(0.89, 0.91, 0.94), vec3(1.09, 1.07, 1.04), dust);
  float grain = 1.0 + (pockets - 0.6) * 0.20;
  diffuseColor.rgb *= mix(vec3(1.0), tint * grain, wear * (1.0 - pv));
  diffuseColor.rgb *= 1.0 - mix(0.24, 0.14, gv) * compaction;
  diffuseColor.rgb = mix( diffuseColor.rgb,
    diffuseColor.rgb * vec3( 0.90, 0.82, 0.70 ) + vec3( 0.030, 0.024, 0.014 ),
    vBlend.w * 0.22 * smoothstep(0.45, 0.92, vSurfaceEdges.x) );
  {
    float av = clamp( vEdge, 0.0, 1.0 ) * ( 1.0 - gv );
    float pile = 0.70 + 0.60 * texture2D( uGravelMap, vMapUv * vec2( 8.0, 1.4 ) ).g;
    float luma = dot( diffuseColor.rgb, vec3( 0.333 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, uAstro * pile * ( 0.55 + 1.5 * luma ), av * 0.90 );
  }
  runoffFringe = fringeAmountAt(vSurfaceEdges.y);
  if (runoffFringe > 0.001) {
    vec3 grass = texture2D(uRunoffTurfMap, runoffTurfUv).rgb * uRunoffTurfTrim;
    vec4 edge = grassFringe(vMapUv * 4.0, -vSurfaceEdges.y, gravelSurface, grass);
    runoffTurf = edge.a * runoffFringe;
    runoffFringeColor = edge.rgb;
  }
}`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            THREE.ShaderChunk.normal_fragment_maps.replace(
              'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
              `vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
               vec3 mapN = mix( textureGrad(normalMap, pavedUv, dx, dy).xyz,
                                texture2D(uGravelNrm, gravelUv * 4.0).xyz, runoffGravel ) * 2.0 - 1.0;
               // Preserve the road join and soften relief under the turf.
               float reliefScale = mix(1.55, 0.10, runoffGravel) * (1.0 - 0.38 * compaction);
               mapN.xy *= mix(1.0, reliefScale, shoulderFade) * (1.0 - runoffTurf * 0.7);`,
            ),
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            diffuseColor.rgb *= mix(0.94, 1.0, shoulderFade);
            diffuseColor.rgb = mix(diffuseColor.rgb, runoffFringeColor, runoffFringe);`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, 1.0, 0.85);
            roughnessFactor = mix(roughnessFactor, 0.985, runoffGravel);
            roughnessFactor = mix(roughnessFactor, 0.98, runoffFringe);`,
          )
          .replace(
            '#include <aomap_fragment>',
            THREE.ShaderChunk.aomap_fragment.replace(
              'texture2D( aoMap, vAoMapUv ).r',
              'mix(textureGrad(aoMap, pavedUv, dFdx(vMapUv), dFdy(vMapUv)).r, 0.81, runoffGravel)',
            ),
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            reflectedLight.directDiffuse *= 1.0 - 0.78 * chipShadow;
            reflectedLight.indirectDiffuse *= 1.0 - 0.32 * chipShadow;
            reflectedLight.directSpecular *= 0.12;
            reflectedLight.indirectSpecular *= 0.16;`,
          )
      }
      m.customProgramCacheKey = () => 'env-runoff'
      return m
    })

    const mesh = new THREE.Mesh(g, mat)
    mat.userData.wetGround = 'runoff'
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
    const COLS = c.compactMesh ? 4 : 6
    const pos: number[] = []
    const uv: number[] = []
    const col: number[] = []
    const vergeDistance: number[] = []
    const idx: number[] = []
    let base = 0

    const sideEdges: { side: number; edge: number; rows: number }[] = []
    for (const side of [-1, 1]) {
      const rowList = cornerRows(this, side)
      sideEdges.push({
        side,
        edge: side < 0 ? base : base + COLS - 1,
        rows: rowList.length,
      })
      for (const r of rowList) {
        const i0 = Math.floor(r) % n
        const i1 = (i0 + 1) % n
        const f = r - Math.floor(r)
        const sm = f === 0 ? c.samples[i0] : c.sampleAt(r * c.step, rowSample)
        const ix0 = this._ci(i0, side)
        const ix1 = this._ci(i1, side)
        const runoff = lerp(this.corr.runoff[ix0], this.corr.runoff[ix1], f)
        const tail = lerp(this.corr.tail[ix0], this.corr.tail[ix1], f)
        const depth = side < 0 ? pitDepth(sm.s, c.length) : -pitTaper
        const pit = depth > -pitTaper
        const pavement = pit ? hw + pitWidth(depth) : 0
        const inner = Math.max(hw + 1.15 + runoff, pavement)
        const shelf = lerp(
          this._outerBarrierWidth(i0, side),
          this._outerBarrierWidth(i1, side),
          f,
        )
        const outer = shelf + tail
        // Mown in 41 m bands, so reflectance flips at that pitch, which broadcast
        // cameras pick up.
        const stripe = 0.985 + 0.03 * (Math.floor(sm.s / 41) % 2)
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
        const frayScale = clamp((tail - 2.0) / 6.0, 0, 1)
        const end = outer - fray * frayScale
        for (let cix = 0; cix < COLS; cix++) {
          // Always put a vertex on the barrier, even when the tail is narrow.
          const column = side < 0 ? COLS - 1 - cix : cix
          const distance =
            column <= 2
              ? lerp(inner, shelf, column / 2)
              : lerp(shelf, end, (column - 2) / (COLS - 3))
          const t = clamp(
            (distance - inner) / Math.max(0.5, outer - inner),
            0,
            1,
          )
          const lat = side * distance
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y =
            column === 0
              ? this._edgeY(sm, lat)
              : this._edgeY(sm, lat) - 0.015 - VERGE_DROP * t * t * t
          if (pit && column < 2) {
            const blend = smoothstep(inner - 1, inner, pavement)
            _v.y = lerp(
              _v.y,
              pitSurfaceY(this, sm, lat),
              blend * (1 - column / 2),
            )
          }
          if (column > 2) {
            const ground = this.terrainHeightAt(_v.x, _v.z)
            const blend = smoothstep(Math.max(shelf, end - 5), end, distance)
            _v.y = lerp(_v.y, Math.min(_v.y, ground - 0.03), blend)
          }
          pos.push(_v.x, _v.y, _v.z)
          uv.push(lat / 3, (r * c.step) / 3)
          vergeDistance.push(distance - inner)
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
            shade * lerp(1.0, 1.37, dirt),
            shade * lerp(1.0, 1.24, dirt),
            shade * lerp(1.0, 1.06, dirt),
          )
        }
      }
      appendGridIndices(idx, rowList.length, COLS, base)
      base += rowList.length * COLS
    }

    // Between two verge vertices the terrain can dip across a triangle
    // diagonal. Close that gap with a separate skirt so the top normals stay smooth.
    const grid = this.terrain
    if (grid) {
      const heights = grid.mesh.geometry.getAttribute('position')
      for (const { side, edge, rows } of sideEdges) {
        const start = pos.length / 3
        for (let i = 0; i < rows; i++) {
          const k = edge + i * COLS
          const x = pos[k * 3],
            y = pos[k * 3 + 1],
            z = pos[k * 3 + 2]
          pos.push(x, y, z, x, y, z)
          vergeDistance.push(vergeDistance[k], vergeDistance[k])
          uv.push(uv[2 * k], uv[2 * k + 1], uv[2 * k], uv[2 * k + 1])
          for (let v = 0; v < 2; v++)
            col.push(col[3 * k], col[3 * k + 1], col[3 * k + 2])
          if (!i) continue
          // Every point of the segment is bounded below by the lowest
          // corner of the grid cells intersecting its bounding box.
          const prev = (k - COLS) * 3
          const x0 = terrainCell(grid.x, Math.min(x, pos[prev]))
          const x1 = terrainCell(grid.x, Math.max(x, pos[prev])) + 1
          const z0 = terrainCell(grid.z, Math.min(z, pos[prev + 2]))
          const z1 = terrainCell(grid.z, Math.max(z, pos[prev + 2])) + 1
          let floor = Math.min(y, pos[prev + 1])
          for (let j = z0; j <= z1; j++)
            for (let l = x0; l <= x1; l++)
              floor = Math.min(floor, heights.getY(j * grid.x.length + l))
          const bottom = (start + i * 2 + 1) * 3 + 1
          pos[bottom] = floor - 0.05
          pos[bottom - 6] = Math.min(pos[bottom - 6], floor - 0.05)
        }
        // Give the vertical face a non-degenerate texture coordinate.
        for (let v = start + 1; v < pos.length / 3; v += 2) {
          uv[2 * v] =
            uv[2 * v - 2] + (side * (pos[3 * v - 2] - pos[3 * v + 1])) / 3
        }
        appendGridIndices(idx, rows, 2, start, side < 0)
      }
    }

    const g = ribbonGeometry(pos, uv, col, idx)
    g.setAttribute(
      'aVergeDistance',
      new THREE.Float32BufferAttribute(vergeDistance, 1),
    )

    const mat = assets.material('env/verge', () => {
      const material = matteTurf(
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
            albedoRetention: 0.48,
            shadow: 0x1e251d,
            mid: 0x364032,
            dry: 0x5a5e4a,
            dirt: 0x655840,
            // The mown stripes are the track a ride-on mower leaves behind.
            stripeMetres: 2.9,
            stripeAxis: 1,
            stripeAmount: 0.055,
            uvPerMetre: 1 / 3,
            macroA: 0.021,
            macroB: 0.0028,
            fine: 0.09,
          },
        ),
      )
      const gravelMaps = tiledMaps('env/gravelMaps', () => gravel.create({}))
      chainCompile(material, 'verge-height-blend', (shader) => {
        shader.uniforms.uVergeGravel = { value: gravelMaps.map }
        shader.uniforms.uVergeTurfTrim = {
          value: new THREE.Color(TURF_ALBEDO_TRIM),
        }
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute float aVergeDistance;\nvarying float vVergeDistance;',
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvVergeDistance = aVergeDistance;',
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            varying float vVergeDistance;
            uniform sampler2D uVergeGravel;
            uniform vec3 uVergeTurfTrim;
            ${shoulderJoinGLSL}`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            float fringeAmount = fringeAmountAt(vVergeDistance);
            float fringeGrass = 1.0;
            if (fringeAmount > 0.001) {
              vec4 stones = texture2D(uVergeGravel, vMapUv * 2.0);
              vec3 grass = texture2D(map, vMapUv).rgb * uVergeTurfTrim;
              vec4 edge = grassFringe(vMapUv * 3.0, vVergeDistance, stones, grass);
              fringeGrass = edge.a;
              diffuseColor.rgb = mix(diffuseColor.rgb, edge.rgb, fringeAmount);
            }`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
            normal = normalize(mix(normal, nonPerturbedNormal, fringeAmount * (1.0 - fringeGrass) * 0.65));`,
          )
      })
      return material
    })
    mat.normalScale.set(1.4, 1.4)
    const mesh = new THREE.Mesh(g, mat)
    mat.userData.wetGround = 'grass'
    mesh.name = 'Verge'
    mesh.receiveShadow = true
    return mesh
  },
  _buildServiceRoad(this: Environment): THREE.Mesh {
    const c = this.circuit
    const n = c.samples.length
    const COLS = c.compactMesh ? 2 : 3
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
        if (
          this.corr.skip[ix] ||
          (side < 0 && pitDepth(c.samples[i].s, c.length) > -pitTaper) ||
          this.corr.tail[ix] < OUTER + 1.5
        ) {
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

    const maps = tiledMaps('env/runoffMaps', () =>
      asphalt.create(trackAsphalt.runoff),
    )
    const mat = assets.material('env/serviceRoad', () => {
      const m = new THREE.MeshStandardMaterial({
        ...mapsToMaterial(maps),
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.45,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        dithering: true,
      })
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, 1.0, 0.85);`,
          )
          .replace(
            '#include <lights_fragment_end>',
            `#include <lights_fragment_end>
            reflectedLight.directSpecular *= 0.12;
            reflectedLight.indirectSpecular *= 0.16;`,
          )
      }
      m.customProgramCacheKey = () => 'env-service-road'
      return m
    })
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
    const rng = this.rngFor('runoff-paint')
    const rows = 10
    const length = 26
    const inner = hw + 4.5
    const outer = inner + 6.5
    const requiredRunoff = outer - (hw + 1.15)
    const halfSpan = Math.ceil(length / (2 * c.step))

    const spots: { i: number; side: number }[] = []
    for (let i = 0; i < n; i += 3) {
      const k = Math.abs(c.samples[i].curvature)
      const ahead = Math.abs(c.samples[(i + 30) % n].curvature)
      if (k < 0.0032 || ahead > k * 0.75) continue
      const side = c.samples[i].curvature > 0 ? 1 : -1
      // Validate the full wordmark footprint, including the material transition.
      let paved = true
      for (let sample = i - halfSpan; sample <= i + halfSpan; sample++) {
        const ix = this._ci((sample + n) % n, side)
        if (
          this.corr.skip[ix] ||
          this.corr.runoff[ix] < requiredRunoff ||
          this.corr.gravel[ix] > 0.1
        ) {
          paved = false
          break
        }
      }
      if (!paved) continue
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

      const step = length / (rows - 1)
      const b0 = bucket.base
      for (let r = 0; r < rows; r++) {
        const s = c.wrapS(spot.i * c.step - length * 0.5 + r * step)
        const sm = c.sampleAt(s)
        const t = r / (rows - 1)
        for (let k = 0; k < 2; k++) {
          const lat = spot.side * (k ? outer : inner)
          _v.copy(sm.position).addScaledVector(sm.right, lat)
          _v.y = this._edgeY(sm, lat) + 0.012
          bucket.pos.push(_v.x, _v.y, _v.z)
          // u must flip on the left-hand apron or the lettering is mirrored.
          bucket.uv.push(spot.side > 0 ? t : 1 - t, k ? 0 : 1)
        }
      }
      appendGridIndices(bucket.idx, rows, 2, b0, spot.side < 0)
      bucket.base += rows * 2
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
