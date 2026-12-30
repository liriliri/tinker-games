import { surfaceOptions } from '../../textures/surfaceOptions'
import {
  buildingGeometry,
  facadeTexture,
} from 'tinker-share/models/environments/city'
import { bushGeometry } from 'tinker-share/models/environments/vegetation/bush'
/** Vegetation, spectator estate, far landscape and distant buildings. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { concrete } from 'tinker-share/textures/road/concrete'

import { setShadows } from 'tinker-share/lib/models/shadow'

import { clamp, lerp } from 'tinker-share/lib/math'
import {
  type CityBand,
  instancedMesh,
  _col,
  _m,
  _one,
  _q,
  _v,
  _v2,
} from '../environment/common'
import { UP } from '../../circuit/layout'
import { tiledMaps } from '../materials'

import { addTrees, treeFoliage } from '../environment/trees'
import { woodlandCanopy } from '../environment/woodland'
import { DiscGrid } from '../environment/forestField'
import type { Environment } from '../environment'
import {
  sampleTerrainHeight,
  shadeWoodlandFloor,
  terrainCell,
  type TerrainGrid,
} from './terrain'

function woodlandChance(env: Environment, x: number, z: number) {
  if (!env.infield(x, z)) {
    let distance = Infinity
    for (const { origin } of env.exteriorDevelopment)
      distance = Math.min(distance, Math.hypot(origin.x - x, origin.z - z))
    return lerp(0.18, 1, THREE.MathUtils.smoothstep(distance, 55, 235))
  }
  const zone = env.infieldZoneAt?.(x, z)
  if (zone === 'woodland') return 0.87
  if (zone === 'meadow') return 0.08
  if (zone) return 0.025
  const developed = env.infieldDevelopment.some(
    (site) => (site.x - x) ** 2 + (site.z - z) ** 2 < 245 ** 2,
  )
  return developed ? 0.08 : 0.35
}
const MAX_PLOT_EARTHWORK = 2.5 // metres, skip sites that would cut deeply into a hillside

export const sceneryPart = {
  _buildTrees(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Trees'
    if (this.landscape.vegetationDensity === 0) return group
    const c = this.circuit
    const { trees: treeKind, vegetationDensity, season } = this.landscape
    const pine = treeKind === 'pine'
    const rng = this.rngFor('hedgerow-scrub')

    const trees: Parameters<typeof addTrees>[1] = []
    const treeRng = this.rngFor('trackside-groves')
    const bushes: THREE.Matrix4[] = []
    const scrubRng = this.rngFor('woodland-floor')
    // Keep trees off the service road, building pads and spectator terraces.
    const footprints: THREE.Box3[] = []
    this.group.traverse((obj) => {
      if (
        !(obj instanceof THREE.InstancedMesh) ||
        !obj.name.endsWith('Foundations')
      )
        return
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox()
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, _m)
        footprints.push(obj.geometry.boundingBox!.clone().applyMatrix4(_m))
      }
    })
    const clear = (x: number, z: number, radius: number) =>
      this.isSiteClear(x, z, 11 + radius) &&
      !footprints.some(
        (b) =>
          x >= b.min.x - radius &&
          x <= b.max.x + radius &&
          z >= b.min.z - radius &&
          z <= b.max.z + radius,
      )
    const slopeAt = (x: number, z: number, y: number): number => {
      const hx = this.terrainHeightAt(x + 8, z)
      const hz = this.terrainHeightAt(x, z + 8)
      return Math.hypot(hx - y, hz - y) / 8
    }
    const plant = (
      x: number,
      z: number,
      shrub: boolean,
      height: number,
      back = false,
      roadside = false,
    ) => {
      const width = height * lerp(0.72, 1.32, treeRng())
      if (
        roadside
          ? !this.isSiteClear(x, z, width * 0.7)
          : !clear(x, z, width * (shrub ? 1.25 : 4.5))
      )
        return
      const y = this.terrainHeightAt(x, z)
      if (slopeAt(x, z, y) > 0.46) return
      const broadleaf = shrub ? 'shrub' : treeRng() < 0.64 ? 'oak' : 'ash'
      const species = pine && !shrub ? 'pine' : broadleaf
      const crownScale = species === 'pine' ? width * 0.72 : width
      _q.setFromAxisAngle(UP, treeRng() * Math.PI * 2)
      _m.compose(
        _v.set(x, y - 0.22, z),
        _q,
        _v2.set(crownScale, height, crownScale),
      )
      const light = lerp(0.72, 1.06, treeRng())
      const warm = lerp(-0.08, 0.14, treeRng())
      const tint = new THREE.Color().setRGB(
        light * (1 + warm),
        light,
        light * (0.91 - warm),
      )
      if (season === 'autumn' && species !== 'pine') {
        tint.r *= 2.4
        tint.g *= 0.72
        tint.b *= 0.55
      }
      trees.push({ species, matrix: _m.clone(), tint, back })
    }

    if (treeKind !== 'none') {
      const streetRng = this.rngFor('access/streetTrees')
      const planted = new DiscGrid(8)
      for (const {
        position: { x, z },
      } of this.streetFrontages) {
        if (streetRng() < vegetationDensity && planted.fits(x, z, 8)) {
          plant(x, z, false, 3.5 + streetRng() * 2, false, true)
          planted.add(x, z, 8)
        }
      }
    }

    // Favour the outside of corners: the side facing away from the turn.
    const nSamples = c.samples.length
    const window = Math.max(2, Math.round(nSamples * 0.012))
    const outer = (i: number, side: number) => {
      const a = c.samples[(i - window + nSamples) % nSamples]
      const b = c.samples[(i + window) % nSamples]
      const r = c.samples[i].right
      // Positive when the track bends toward +right.
      const bend =
        r.x * (b.tangent.x - a.tangent.x) + r.z * (b.tangent.z - a.tangent.z)
      const k = Math.min(1, Math.max(-1, -bend * side * 6))
      return 0.2 + 0.8 * (0.5 + 0.5 * k)
    }

    // Variable-density Poisson-disc scatter in a strip beside each kerb. A
    // world-space density field decides where forest blocks and clearings
    // sit; the local disc radius shrinks as density grows, so dense blocks
    // pack tightly while thin stretches stay open.
    const R_MIN = 6.5
    const R_MAX = 30
    const NEAR = 14
    const FAR = 170
    const grid = new DiscGrid(R_MAX)
    const treeDensity = treeKind === 'none' ? 0 : vegetationDensity
    const attempts = Math.round((c.length * (FAR - NEAR) * treeDensity) / 11)
    for (const side of [-1, 1]) {
      for (let n = 0; n < attempts; n++) {
        const s = treeRng() * c.length
        const i = c.sampleIndex(s)
        if (this.corr.skip[this._ci(i, side)]) continue
        const sm = c.samples[i]
        const out = NEAR + treeRng() * (FAR - NEAR)
        const lat = side * (this._outerBarrierWidth(i, side) + out)
        const x = sm.position.x + sm.right.x * lat
        const z = sm.position.z + sm.right.z * lat
        // Dense blocks gather on the outside of corners and thin out with
        // distance from the circuit, where the woodland backdrop takes over.
        const dens =
          this.densityFields.forestDensity(x, z) *
          outer(i, side) *
          woodlandChance(this, x, z) *
          (1 - 0.75 * clamp((out - 60) / 110, 0, 1))
        if (treeRng() > dens) continue
        const r = R_MIN + (1 - dens) ** 1.5 * (R_MAX - R_MIN)
        if (!grid.fits(x, z, r)) continue
        // Combine distance taper with wide per-tree variation (plus occasional
        // taller canopy trees and younger shorter ones) so the treeline isn't flat.
        const distRise = clamp((out - NEAR) / 140, 0, 1) * 0.42
        const rH = treeRng()
        const height =
          lerp(0.62, 1.95, rH * rH * 0.65 + rH * 0.35) +
          distRise +
          (treeRng() < 0.14 ? lerp(0.25, 0.55, treeRng()) : 0)
        const before = trees.length
        plant(x, z, false, height, out > 50)
        if (trees.length === before) continue
        grid.add(x, z, r)
        // Understory: dense woods get shrubs and thickets under the crowns.
        if (treeRng() < 0.15 + 0.6 * dens) {
          const a = treeRng() * Math.PI * 2
          const d = 3 + treeRng() * 4
          plant(
            x + Math.cos(a) * d,
            z + Math.sin(a) * d,
            true,
            lerp(1.25, 2.55, treeRng()),
            out > 50,
          )
        }
        if (treeRng() < 0.3 * dens && this._sampleField(x, z).d > 40) {
          const bx = x + (scrubRng() - 0.5) * 8
          const bz = z + (scrubRng() - 0.5) * 8
          const y = this.terrainHeightAt(bx, bz)
          if (clear(bx, bz, 7) && slopeAt(bx, bz, y) < 0.32) {
            _q.setFromAxisAngle(UP, scrubRng() * Math.PI * 2)
            _m.compose(
              _v.set(bx, y - 0.55, bz),
              _q,
              _v2.set(1.8 + scrubRng() * 0.8, 1.8 + scrubRng() * 1.6, 2),
            )
            bushes.push(_m.clone())
          }
        }
      }
    }
    const previewRng = this.rngFor('preview-vegetation')
    const visibleTrees =
      this.vegetationFraction < 1
        ? trees.filter(() => previewRng() < this.vegetationFraction)
        : trees
    addTrees(group, visibleTrees, this.detail === 'low')
    const bushGeo = assets.geometry('env/bush', () => bushGeometry('low'))
    const bushMat = treeFoliage('oak')
    const n = c.samples.length
    for (let clump = 0; clump < Math.round(70 * vegetationDensity); clump++) {
      const i0 = Math.floor(rng() * n)
      const side = rng() < 0.5 ? -1 : 1
      if (this.corr.skip[this._ci(i0, side)]) continue
      const d0 = this.corr.carve[this._ci(i0, side)] + 60 + rng() * 130
      const span = 18 + Math.floor(rng() * 26)
      // gateways: an 8–20 m break every so often.
      let walk = 0,
        gate = -1
      for (let j = 0; j < span; j++) {
        walk = clamp(walk + (rng() - 0.5) * 1.5, -4, 4)
        if (gate < 0 && j > 3 && rng() < 0.1)
          gate = j + 4 + Math.floor(rng() * 6)
        if (gate >= 0 && j < gate) continue
        if (gate >= 0 && j === gate) gate = -1
        const i = (i0 + j) % n
        const sm = c.samples[i]
        const lat = side * (d0 + walk + (rng() - 0.5) * 2.5)
        _v.copy(sm.position).addScaledVector(sm.right, lat)
        _v.addScaledVector(sm.tangent, (rng() - 0.5) * c.step)
        if (this._sampleField(_v.x, _v.z).d < 85 || !clear(_v.x, _v.z, 3))
          continue
        _v.y = this.terrainHeightAt(_v.x, _v.z) - 0.3
        this._alongTrack(sm, _q)
        const s = 0.8 + rng() * 0.5
        _m.compose(_v, _q, _v2.set(s, s * (0.62 + rng() * 0.3), s))
        bushes.push(_m.clone())
      }
    }
    const visibleBushes =
      this.vegetationFraction < 1
        ? bushes.filter(() => previewRng() < this.vegetationFraction)
        : bushes
    if (visibleBushes.length) {
      const bush = instancedMesh(bushGeo, bushMat, visibleBushes, {
        name: 'Bushes',
        castShadow: true,
      })
      group.add(bush)
    }
    if (this.terrain && (visibleTrees.length || visibleBushes.length))
      shadeWoodlandFloor(
        this.terrain,
        visibleTrees.map(({ matrix }) => matrix),
        visibleBushes,
        season === 'autumn',
      )
    return group
  },
  _buildFarLandscape(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'FarLandscape'
    const { trees: treeKind, vegetationDensity, season } = this.landscape
    if (vegetationDensity === 0) return group
    const pine = treeKind === 'pine'
    const rng = this.rngFor('farland')
    const previewRng = this.rngFor('preview-woodland')

    // Scatter loose patches along woodland edges, with no shared row direction.
    const scrub = this.rngFor('far-scrub')
    const shrubs: THREE.Matrix4[] = []
    const { minX, maxX, minZ, maxZ } = this.bounds
    const area = (maxX - minX + 1400) * (maxZ - minZ + 1400)
    const patches = this.showFarShrubs
      ? Math.round((area * vegetationDensity) / 18000)
      : 0
    for (let i = 0; i < patches; i++) {
      const cx = lerp(minX - 700, maxX + 700, scrub())
      const cz = lerp(minZ - 700, maxZ + 700, scrub())
      if (
        Math.hypot(cx - this.centre.x, cz - this.centre.z) >
        this.radius + 550
      )
        continue
      const density = this.densityFields.forestDensity(cx, cz)
      if (scrub() > (0.35 + 0.6 * density) * woodlandChance(this, cx, cz))
        continue
      const angle = scrub() * Math.PI * 2
      const dx = Math.cos(angle),
        dz = Math.sin(angle)
      const length = lerp(7, 26, scrub())
      const width = length * lerp(0.25, 0.8, scrub())
      const count = Math.round(length * lerp(0.5, 1.1, scrub()))
      for (let j = 0; j < count; j++) {
        const theta = scrub() * Math.PI * 2
        const radius = Math.sqrt(scrub())
        const along = length * radius * Math.cos(theta)
        const across = width * radius * Math.sin(theta)
        const x = cx + dx * along - dz * across
        const z = cz + dz * along + dx * across
        if (this._sampleField(x, z).d < 78 || this._inStructure(x, z, 3))
          continue
        const y = this.terrainHeightAt(x, z)
        const hx = this.terrainHeightAt(x + 8, z)
        const hz = this.terrainHeightAt(x, z + 8)
        if (Math.hypot(hx - y, hz - y) / 8 > 0.16) continue
        const s = lerp(0.85, 1.55, scrub()) * (1 - 0.3 * radius)
        _q.setFromAxisAngle(UP, angle + scrub() * Math.PI)
        _m.compose(
          _v.set(x, y - 0.25, z),
          _q,
          _v2.set(s, s * lerp(0.72, 1.25, scrub()), s),
        )
        shrubs.push(_m.clone())
      }
    }
    if (shrubs.length) {
      const geometry = assets.geometry('env/bush', () => bushGeometry('low'))
      group.add(
        instancedMesh(geometry, treeFoliage('oak'), shrubs, {
          name: 'FarShrubs',
          castShadow: true,
        }),
      )
    }

    // Small overlapping groves follow the ground even when viewed across a valley.
    const c = this.circuit
    const valleyY =
      c.samples.reduce((sum, sm) => sum + sm.position.y, 0) / c.samples.length
    const trees: THREE.Matrix4[] = []
    const colours: number[] = []
    const count = treeKind === 'none' ? 0 : Math.round(500 * vegetationDensity)
    for (let i = 0; i < count; i++) {
      const si = Math.floor(((i + rng()) / count) * c.samples.length)
      const sm = c.samples[si]
      const side = rng() < 0.5 ? -1 : 1
      const out = this.corr.barrier[this._ci(si, side)] + lerp(150, 420, rng())
      const cx = sm.position.x + sm.right.x * side * out
      const cz = sm.position.z + sm.right.z * side * out
      if (rng() > 0.3 + 0.7 * this.densityFields.forestDensity(cx, cz)) continue
      if (rng() > woodlandChance(this, cx, cz)) continue
      const size = lerp(1.25, 2.15, rng())
      const density = 16 + Math.floor(rng() * 15)
      for (let j = 0; j < density; j++) {
        const angle = j * 2.39996 + rng() * 0.5
        const r = Math.sqrt(j) * size * 3.9
        const x = cx + Math.cos(angle) * r
        const z = cz + Math.sin(angle) * r
        if (this._sampleField(x, z).d < 205 || this._inStructure(x, z, 8))
          continue
        const y = this.terrainHeightAt(x, z)
        if (y > valleyY + 68 || this.terrainSlopeAt(x, z, 8) > 0.46) continue
        const h = size * lerp(0.5, 1.45, rng()) * (1 - (0.23 * j) / density)
        const w = size * lerp(0.85, 1.3, rng()) * (pine ? 0.72 : 1)
        _q.setFromAxisAngle(UP, rng() * Math.PI * 2)
        _m.compose(
          _v.set(x, y - (j % 4 === 0 ? h * 2.9 : h * 1.25), z),
          _q,
          _v2.set(w, h, w),
        )
        const light = lerp(0.45, 0.8, rng())
        const warm = lerp(-0.1, 0.14, rng())
        const tint = _col.setRGB(
          light * (1 + warm),
          light,
          light * (0.94 - warm),
        )
        if (season === 'autumn' && !pine) {
          tint.r *= 2.4
          tint.g *= 0.72
          tint.b *= 0.55
        }
        if (
          this.vegetationFraction < 1 &&
          previewRng() >= this.vegetationFraction
        )
          continue
        trees.push(_m.clone())
        colours.push(tint.r, tint.g, tint.b)
      }
    }
    if (trees.length) {
      const canopy = woodlandCanopy(pine ? 'pine' : 'oak')
      const trunk = assets.geometry('env/woodland-trunk', () =>
        new THREE.CylinderGeometry(0.12, 0.32, 7, 4, 1, true).translate(
          0,
          3.5,
          0,
        ),
      )
      const bark = assets.material(
        'env/woodland-bark',
        () => new THREE.MeshLambertMaterial({ color: 0x45382c }),
      )
      group.add(
        instancedMesh(canopy.geometry, canopy.material, trees, {
          name: 'Woodland-leaves',
          colours,
        }),
        instancedMesh(trunk, bark, trees, { name: 'Woodland-trunks' }),
      )
    }
    setShadows(group, false, false)
    return group
  },
  _buildDistantBuildings(this: Environment, terrain: TerrainGrid): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Skyline'
    const rng = this.rngFor('environment/buildings')

    const facade = assets.texture('env/facade', facadeTexture)
    const cityMaps = tiledMaps('env/cityMaps', () =>
      concrete.create(surfaceOptions.city),
    )
    const mat = assets.material(
      'env/buildingMat',
      () =>
        new THREE.MeshStandardMaterial({
          map: facade,
          normalMap: cityMaps.normalMap,
          roughnessMap: cityMaps.ormMap,
          normalScale: new THREE.Vector2(0.35, 0.35),
          vertexColors: true,
          color: 0xffffff,
          roughness: 0.86,
          metalness: 0.04,
          envMapIntensity: 0.9,
        }),
    )

    const track = this.circuit.track
    const urban = track?.category === 'city' || !!track?.street
    const bands: CityBand[] = urban
      ? [
          {
            mode: 'track',
            kinds: [6, 8, 8, 6, 8, 0, 8, 6, 1],
            n: 260,
            r0: 36,
            r1: 170,
            s0: 0.78,
            s1: 1.28,
            tone: [0.16, 0.36],
          },
          {
            mode: 'track',
            kinds: [8, 8, 0, 1, 6, 8, 5, 0],
            n: 220,
            r0: 140,
            r1: 420,
            s0: 0.9,
            s1: 1.5,
            tone: [0.16, 0.34],
          },
          {
            mode: 'ring',
            kinds: [0, 1, 8, 8, 5, 6, 0],
            n: 180,
            r0: 260,
            r1: 720,
            s0: 0.95,
            s1: 1.6,
            tone: [0.18, 0.36],
          },
        ]
      : [
          {
            mode: 'track',
            kinds: [2, 7, 3, 6, 2, 6, 4],
            n: 130,
            r0: 140,
            r1: 520,
            s0: 0.85,
            s1: 1.45,
            tone: [0.16, 0.34],
          },
          {
            mode: 'ring',
            kinds: [2, 2, 3, 4, 6, 7],
            n: 140,
            r0: 260,
            r1: 720,
            s0: 0.9,
            s1: 1.65,
            tone: [0.22, 0.38],
          },
        ]
    const c = this.circuit
    const nS = c.samples.length
    const { mesh, x, z } = terrain
    const positions = mesh.geometry.getAttribute('position')
    const reserved = new Uint8Array(positions.count)
    const footprint = new THREE.Box3()
    const buildingBounds: THREE.Box3[] = []

    const levelPlot = (bounds: THREE.Box3): number | undefined => {
      // Level every triangle under the footprint; adjacent triangles transition
      // to the hillside without a separate slab or seam.
      const i0 = terrainCell(x, bounds.min.x - 1)
      const i1 = terrainCell(x, bounds.max.x + 1) + 1
      const j0 = terrainCell(z, bounds.min.z - 1)
      const j1 = terrainCell(z, bounds.max.z + 1) + 1
      const height = sampleTerrainHeight(terrain, _v.x, _v.z)
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const index = j * x.length + i
          if (
            reserved[index] ||
            Math.abs(positions.getY(index) - height) > MAX_PLOT_EARTHWORK ||
            this._sampleField(x[i], z[j]).d < 220 ||
            this._inStructure(x[i], z[j], 2)
          )
            return
        }
      }

      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const index = j * x.length + i
          positions.setY(index, height)
          reserved[index] = 1
        }
      }
      return height
    }

    const cityGeometry = (kind: number): THREE.BufferGeometry =>
      assets.geometry(`env/city-${kind}`, () => buildingGeometry(kind))

    // Buildings gather into settlements (a world-space density field) and keep
    // their distance from one another rather than sitting at even intervals.
    const lots = new DiscGrid(100)
    for (let bi = 0; bi < bands.length; bi++) {
      const b = bands[bi]
      const candidates = b.n * 3
      const buckets = new Map<number, { m: THREE.Matrix4[]; c: number[] }>()
      for (let i = 0; i < candidates; i++) {
        const kind = b.kinds[Math.floor(rng() * b.kinds.length)]
        if (b.mode === 'track') {
          const si = Math.floor(((i + rng()) / candidates) * nS) % nS
          const sm = c.samples[si]
          const side = rng() < 0.5 ? -1 : 1
          const out =
            this.corr.barrier[this._ci(si, side)] +
            lerp(b.r0, b.r1, Math.pow(rng(), 0.8))
          _v.set(
            sm.position.x +
              sm.right.x * side * out +
              sm.tangent.x * (rng() - 0.5) * 200,
            0,
            sm.position.z +
              sm.right.z * side * out +
              sm.tangent.z * (rng() - 0.5) * 200,
          )
          if (this._sampleField(_v.x, _v.z).d < 190) continue
        } else {
          const a = ((i + rng() * 0.9) / candidates) * Math.PI * 2
          const r = this.radius + lerp(b.r0, b.r1, Math.pow(rng(), 0.7))
          _v.set(
            this.centre.x + Math.cos(a) * r,
            0,
            this.centre.z + Math.sin(a) * r,
          )
        }
        let district: (typeof this.exteriorDevelopment)[number] | undefined
        let distance = 340
        if (b.mode === 'track' && !this.infield(_v.x, _v.z)) {
          for (const site of this.exteriorDevelopment) {
            const d = Math.hypot(site.origin.x - _v.x, site.origin.z - _v.z)
            if (d >= distance) continue
            district = site
            distance = d
          }
        }
        const settlement = district
          ? 1 - THREE.MathUtils.smoothstep(distance, 100, 340)
          : 0
        const density = this.densityFields.townDensity(
          _v.x,
          _v.z,
          urban ? 0.45 : 0.04,
        )
        const town = lerp(density, 1, settlement * 0.65)
        if (rng() > town) continue
        const spacing = 28 + (1 - town) * 60
        if (!lots.fits(_v.x, _v.z, spacing)) continue
        const s = lerp(b.s0, b.s1, Math.pow(rng(), 1.4))
        _v2.set(
          s * (0.82 + rng() * 0.42),
          s * (0.78 + rng() * 0.55),
          s * (0.82 + rng() * 0.42),
        )
        const orientation = rng()
        if (district) {
          _q.setFromAxisAngle(UP, (Math.floor(orientation * 4) * Math.PI) / 2)
          _q.premultiply(district.yaw)
        } else {
          _q.setFromAxisAngle(UP, orientation * Math.PI * 2)
        }
        _m.compose(_v, _q, _v2)
        const g = b.tone[0] + rng() * b.tone[1]
        const cool = 0.94 + rng() * 0.16
        const geometry = cityGeometry(kind)
        if (!geometry.boundingBox) geometry.computeBoundingBox()
        const bounds = geometry.boundingBox!
        footprint.copy(bounds).applyMatrix4(_m)
        const height = levelPlot(footprint)
        if (height === undefined) continue
        lots.add(_v.x, _v.z, spacing)
        _v.y = height - 0.03
        _m.setPosition(_v)
        buildingBounds.push(bounds.clone().applyMatrix4(_m))
        let list = buckets.get(kind)
        if (!list) buckets.set(kind, (list = { m: [], c: [] }))
        list.m.push(_m.clone())

        list.c.push(g * (2.0 - cool) * 0.98, g, g * cool)
      }
      for (const [kind, list] of buckets) {
        // Keep the distant skyline out of the circuit's shadow bounds.
        const nearTrack = urban && bi === 0
        const inst = instancedMesh(cityGeometry(kind), mat, list.m, {
          castShadow: nearTrack,
          receiveShadow: nearTrack,
          name: `City${bi}-${kind}`,
          colours: list.c,
        })
        group.add(inst)
      }
    }
    positions.needsUpdate = true
    this.accessBounds.push(...buildingBounds)
    terrain.finishGrading?.(reserved)
    delete terrain.finishGrading
    mesh.geometry.computeBoundingBox()
    mesh.geometry.computeBoundingSphere()
    return group
  },
}
