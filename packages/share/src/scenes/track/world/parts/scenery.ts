import { surfaceOptions } from '../../textures/surfaceOptions'
import {
  buildingGeometry,
  cityHasStoreys,
} from 'tinker-share/models/environments/city'
import { facadeTexture } from 'tinker-share/textures/materials/facade'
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
  _q,
  _v,
  _v2,
} from '../environment/common'
import { UP } from '../../circuit/layout'
import { tiledMaps } from '../materials'

import { addTrees, treeFoliage, treeModel } from '../environment/trees'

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
    return lerp(0.45, 1, THREE.MathUtils.smoothstep(distance, 45, 190))
  }
  const zone = env.infieldZoneAt?.(x, z)
  if (zone && zone !== 'meadow') return 0
  return env.infieldDevelopment.some(
    (site) => (site.x - x) ** 2 + (site.z - z) ** 2 < 245 ** 2,
  )
    ? 0
    : 0.04
}
const MAX_PLOT_EARTHWORK = 2.5 // metres, skip sites that would cut deeply into a hillside
const NEAR_TREE_KEEP_RATIO = 0.42
const FAR_TREE_KEEP_RATIO = 0.9

export const sceneryPart = {
  _buildTrees(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Trees'
    if (this.landscape.vegetationDensity === 0) return group
    const c = this.circuit
    const { trees: treeKind, vegetationDensity, season } = this.landscape
    const pine = treeKind === 'pine'

    const trees: Parameters<typeof addTrees>[1] = []
    const treeRng = this.rngFor('trackside-groves')
    const thinningRng = this.rngFor('tree-thinning')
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
      if (!roadside && thinningRng() >= NEAR_TREE_KEEP_RATIO) return
      const width = height * lerp(0.72, 1.32, treeRng())
      if (
        roadside
          ? !clear(x, z, width * 1.2)
          : !clear(x, z, width * (shrub ? 1.25 : 4.5))
      )
        return
      const y = this.terrainHeightAt(x, z)
      if (slopeAt(x, z, y) > 0.46) return
      const broadleaf = shrub ? 'shrub' : treeRng() < 0.64 ? 'oak' : 'ash'
      const species = pine && !shrub ? 'pine' : broadleaf
      const crownScale = species === 'pine' ? width * 0.85 : width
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
      const planted = new DiscGrid(12)
      for (const {
        position: { x, z },
      } of this.streetFrontages) {
        const keep = this.infield(x, z) ? 0.25 : NEAR_TREE_KEEP_RATIO
        if (streetRng() < vegetationDensity * keep && planted.fits(x, z, 12)) {
          plant(x, z, false, 3.2 + streetRng() * 2.2, false, true)
          planted.add(x, z, 12)
        }
      }
    }

    // Keep the outside of corners more open for runoff, marshal posts and
    // spectator sightlines; let woodland build up further behind the barrier.
    const nSamples = c.samples.length
    const window = Math.max(2, Math.round(nSamples * 0.012))
    const cornerClear = (i: number, side: number) => {
      const a = c.samples[(i - window + nSamples) % nSamples]
      const b = c.samples[(i + window) % nSamples]
      const r = c.samples[i].right
      // Positive when the track bends toward +right.
      const bend =
        r.x * (b.tangent.x - a.tangent.x) + r.z * (b.tangent.z - a.tangent.z)
      const isOuter = Math.min(1, Math.max(-1, -bend * side * 6))
      return 0.45 + 0.55 * (0.5 - 0.5 * isOuter)
    }

    // Set the treeline back behind runoff and spectator banks (especially for
    // open modern circuits), stepping down to simplified back-row trees and
    // letting Woodland close off the far backdrop.
    const R_MIN = 8
    const R_MAX = 20
    const NEAR = 16
    const FAR = 56
    const FRONT_END = 34
    const grid = new DiscGrid(R_MAX)
    const treeDensity = treeKind === 'none' ? 0 : vegetationDensity
    const attempts = Math.round((c.length * (FAR - NEAR) * treeDensity) / 18)
    for (const side of [-1, 1]) {
      for (let n = 0; n < attempts; n++) {
        const s = treeRng() * c.length
        const i = c.sampleIndex(s)
        if (this.corr.skip[this._ci(i, side)]) continue
        const sm = c.samples[i]
        const out = NEAR + Math.pow(treeRng(), 1.15) * (FAR - NEAR)
        const lat = side * (this._outerBarrierWidth(i, side) + out)
        const x = sm.position.x + sm.right.x * lat
        const z = sm.position.z + sm.right.z * lat
        // Keep the infield sparse with only occasional trees behind the verge.
        const infield = this.infield(x, z)
        if (infield && out > 30) continue
        const dens =
          lerp(0.32, 1, this.densityFields.forestDensity(x, z)) *
          lerp(0.55, 1, cornerClear(i, side)) *
          (infield ? 0.25 : woodlandChance(this, x, z)) *
          (1 - 0.3 * clamp((out - 36) / (FAR - 36), 0, 1))
        if (treeRng() > dens) continue
        const r = R_MIN + (1 - dens) ** 1.5 * (R_MAX - R_MIN)
        if (!grid.fits(x, z, r)) continue
        // Combine distance taper with wide per-tree variation (plus occasional
        // taller canopy trees and younger shorter ones) so the treeline isn't flat.
        const distRise = clamp((out - NEAR) / (FAR - NEAR), 0, 1) * 0.38
        const rH = treeRng()
        const height =
          lerp(0.62, 1.95, rH * rH * 0.65 + rH * 0.35) +
          distRise +
          (treeRng() < 0.14 ? lerp(0.25, 0.55, treeRng()) : 0)
        const isBack = out > FRONT_END
        const before = trees.length
        plant(x, z, false, height, isBack)
        if (trees.length === before) continue
        grid.add(x, z, r)
        // Understory: dense front woods get shrubs and thickets under the crowns.
        if (!isBack && !infield && treeRng() < 0.15 + 0.55 * dens) {
          const a = treeRng() * Math.PI * 2
          const d = 3 + treeRng() * 4
          plant(
            x + Math.cos(a) * d,
            z + Math.sin(a) * d,
            true,
            lerp(1.25, 2.55, treeRng()),
            false,
          )
        }
        // Keep subsequent seeded tree placements stable after removing scrub.
        treeRng()
      }
    }
    addTrees(group, trees, this.detail === 'low')
    if (this.terrain && trees.length)
      shadeWoodlandFloor(
        this.terrain,
        trees.map(({ matrix }) => matrix),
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
    const thinningRng = this.rngFor('woodland-thinning')

    // Small overlapping groves close off the rear view behind the trackside trees.
    const c = this.circuit
    const valleyY =
      c.samples.reduce((sum, sm) => sum + sm.position.y, 0) / c.samples.length
    const trees: THREE.Matrix4[] = []
    const colours: number[] = []
    const planted = new DiscGrid(8)
    const perSide =
      treeKind === 'none' ? 0 : Math.round(180 * vegetationDensity)
    const count = perSide * 2
    const preview = this.detail === 'low'
    for (let i = 0; i < count; i++) {
      const si = c.sampleIndex(
        ((Math.floor(i / 2) + rng()) / perSide) * c.length,
      )
      const sm = c.samples[si]
      const side = i % 2 === 0 ? -1 : 1
      const depth = i % 4 < 2 ? lerp(42, 130, rng()) : lerp(130, 240, rng())
      const out = this.corr.barrier[this._ci(si, side)] + depth
      const cx = sm.position.x + sm.right.x * side * out
      const cz = sm.position.z + sm.right.z * side * out
      if (this.infield(cx, cz)) continue
      if (rng() > 0.68 + 0.32 * this.densityFields.forestDensity(cx, cz))
        continue
      if (rng() > woodlandChance(this, cx, cz)) continue
      const size = lerp(1.25, 2.15, rng())
      const density = 16 + Math.floor(rng() * 16)
      for (let j = 0; j < density; j++) {
        const angle = j * 2.39996 + rng() * 0.5
        const r = Math.sqrt(j) * size * 3.9
        const x = cx + Math.cos(angle) * r
        const z = cz + Math.sin(angle) * r
        if (!planted.fits(x, z, 8) || this._sampleField(x, z).d < 65) continue
        if (this._inStructure(x, z, 12)) continue
        const y = this.terrainHeightAt(x, z)
        if (y > valleyY + 68 || this.terrainSlopeAt(x, z, 8) > 0.46) continue
        const h =
          size *
          lerp(0.58, pine ? 1.17 : 1.45, rng()) *
          (1 - (0.23 * j) / density)
        const w = size * lerp(0.85, 1.3, rng()) * (pine ? 0.85 : 1)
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
        planted.add(x, z, 8)
        if (thinningRng() >= FAR_TREE_KEEP_RATIO) continue
        trees.push(_m.clone())
        colours.push(tint.r, tint.g, tint.b)
      }
    }
    if (trees.length) {
      const species = pine ? 'pine' : 'oak'
      // Far backdrop groves always start on the baked 8x2 impostor atlas so
      // high outer density doesn't explode 3D triangle counts.
      const canopy = woodlandCanopy(species)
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
          name: preview ? 'Woodland-leaves' : `WoodlandCanopy-${species}`,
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
            kinds: [2, 2, 6, 6, 8, 3, 7],
            n: 55,
            r0: 260,
            r1: 650,
            s0: 0.72,
            s1: 1.15,
            tone: [0.16, 0.34],
          },
          {
            mode: 'ring',
            kinds: [2, 2, 6, 6, 8, 3, 7, 4],
            n: 65,
            r0: 420,
            r1: 920,
            s0: 0.76,
            s1: 1.25,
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
      const core = this.bounds
      const dx = Math.max(core.minX - bounds.min.x, bounds.max.x - core.maxX, 0)
      const dz = Math.max(core.minZ - bounds.min.z, bounds.max.z - core.maxZ, 0)
      if (Math.hypot(dx, dz) > this.skylineMargin) return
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
    const chimneySites: { x: number; z: number; tall: boolean }[] = []
    let tallChimneys = 0
    // Place one seeded industrial zone opposite the start/finish straight.
    const startAng = Math.atan2(
      c.samples[0].position.z - this.centre.z,
      c.samples[0].position.x - this.centre.x,
    )
    const industrialAngle = startAng + Math.PI + (rng() - 0.5) * 0.9
    const industrialPool = [2, 2, 3, 7, 4]
    const townPool = [6, 6, 8, 8, 0]
    const ruralPool = [6, 6, 2]
    const angleDiff = (a: number, b: number) =>
      Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
    for (let bi = 0; bi < bands.length; bi++) {
      const b = bands[bi]
      const candidates = b.n * 3
      const buckets = new Map<number, { m: THREE.Matrix4[]; c: number[] }>()
      for (let i = 0; i < candidates; i++) {
        let kind = b.kinds[Math.floor(rng() * b.kinds.length)]
        let baseYaw = 0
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
          baseYaw = Math.atan2(sm.tangent.x, sm.tangent.z)
          if (this._sampleField(_v.x, _v.z).d < 190) continue
        } else {
          const a = ((i + rng() * 0.9) / candidates) * Math.PI * 2
          const r = this.radius + lerp(b.r0, b.r1, Math.pow(rng(), 0.7))
          _v.set(
            this.centre.x + Math.cos(a) * r,
            0,
            this.centre.z + Math.sin(a) * r,
          )
          baseYaw = Math.atan2(this.centre.x - _v.x, this.centre.z - _v.z)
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
        if (!urban) {
          const bearing = Math.atan2(_v.z - this.centre.z, _v.x - this.centre.x)
          const pool =
            b.mode === 'ring' && angleDiff(bearing, industrialAngle) < 0.65
              ? industrialPool
              : settlement > 0.35 || town > 0.55
                ? townPool
                : ruralPool
          kind = pool[Math.floor(rng() * pool.length)]
        }
        if (kind === 4) {
          const tooClose = chimneySites.some(
            (site) => Math.hypot(site.x - _v.x, site.z - _v.z) < 400,
          )
          if (tallChimneys >= 2 || tooClose) kind = 2
        } else if (kind === 7) {
          const tooClose = chimneySites.some(
            (site) => Math.hypot(site.x - _v.x, site.z - _v.z) < 220,
          )
          if (tooClose) kind = 2
        }
        const s = lerp(b.s0, b.s1, Math.pow(rng(), 1.4))
        const sx = s * (0.82 + rng() * 0.42)
        const sy = s * (0.78 + rng() * 0.55)
        const sz = s * (0.82 + rng() * 0.42)
        // Vary the skyline without stretching the apparent room heights.
        _v2.set(sx, cityHasStoreys(kind) ? clamp(sy, 0.9, 1.2) : sy, sz)
        const orientation = rng()
        const quarterTurn = (Math.floor(orientation * 4) * Math.PI) / 2
        if (district) {
          _q.setFromAxisAngle(UP, quarterTurn)
          _q.premultiply(district.yaw)
        } else {
          _q.setFromAxisAngle(UP, baseYaw + quarterTurn)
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
        if (kind === 4) {
          tallChimneys++
          chimneySites.push({ x: _v.x, z: _v.z, tall: true })
        } else if (kind === 7) {
          chimneySites.push({ x: _v.x, z: _v.z, tall: false })
        }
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
