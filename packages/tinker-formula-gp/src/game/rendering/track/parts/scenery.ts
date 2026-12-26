import { surfaceOptions } from '../../textures/surfaceOptions'
import { vegetationOptions } from '../../textures/vegetationOptions'
import { facade as facadeTexture } from 'tinker-share/textures/scenic/facade'
import type { TreeMassOptions } from 'tinker-share/textures/terrain/treeMass'
import { bushGeometry } from 'tinker-share/models/environments/vegetation/bush'
import { hedgeGeometry } from 'tinker-share/models/environments/vegetation/hedge'
import { woodlandGeometry } from 'tinker-share/models/environments/vegetation/woodland'
import { buildingGeometry } from 'tinker-share/models/environments/city'
/** Vegetation, spectator estate, far landscape and distant buildings. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { concrete } from 'tinker-share/textures/road/concrete'
import { makeRng, hashSeed } from 'tinker-share/lib/textures/noise'

import { setShadows } from 'tinker-share/lib/models/shadow'

import { clamp, lerp } from 'tinker-share/lib/math'
import {
  type CityBand,
  type MassBand,
  instancedMesh,
  _col,
  _m,
  _one,
  _q,
  _v,
  _v2,
} from '../environment/common'
import { UP } from '../circuit/layout'
import { tiledMaps } from '../materials'

import { aerialPerspective, treeMassTexture } from '../environment/foliage'
import { addTrees } from '../environment/trees'
import type { Environment } from '../environment'
import { sampleTerrainHeight, terrainCell, type TerrainGrid } from './terrain'

const MAX_PLOT_EARTHWORK = 2.5 // metres, skip sites that would cut deeply into a hillside

export const sceneryPart = {
  _buildTrees(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Trees'
    const c = this.circuit
    const rng = this.rng

    const low = this.detail === 'low'
    const trees: Parameters<typeof addTrees>[1] = []
    const treeRng = makeRng(hashSeed('trackside-groves'))
    const groveCount = low ? 150 : 460
    const slopeAt = (x: number, z: number, y: number): number => {
      const hx = this.terrainHeightAt(x + 8, z)
      const hz = this.terrainHeightAt(x, z + 8)
      return Math.hypot(hx - y, hz - y) / 8
    }
    for (let i = 0; i < groveCount; i++) {
      const si = Math.floor(((i + treeRng()) / groveCount) * c.samples.length)
      const sample = c.samples[si]
      const side = treeRng() < 0.5 ? -1 : 1
      const setback =
        this.corr.barrier[this._ci(si, side)] + lerp(42, 300, treeRng() ** 1.55)
      const centreX =
        sample.position.x +
        sample.right.x * side * setback +
        sample.tangent.x * (treeRng() - 0.5) * 24
      const centreZ =
        sample.position.z +
        sample.right.z * side * setback +
        sample.tangent.z * (treeRng() - 0.5) * 24
      const count = 5 + Math.floor(treeRng() * 6)
      for (let j = 0; j < count; j++) {
        const angle = treeRng() * Math.PI * 2
        const radius = lerp(2.5, 22, Math.pow(treeRng(), 0.72))
        const x = centreX + Math.cos(angle) * radius
        const z = centreZ + Math.sin(angle) * radius
        if (this._sampleField(x, z).d < 38 || this._inStructure(x, z, 11))
          continue
        const y = this.terrainHeightAt(x, z)
        // Skip overly steep cliff faces where upright trunks look unnaturally planted.
        if (slopeAt(x, z, y) > 0.48) continue
        const species = treeRng() < 0.6 ? 'oak' : 'ash'
        const height = lerp(0.76, 1.58, treeRng())
        const width =
          height *
          (species === 'oak'
            ? lerp(0.92, 1.32, treeRng())
            : lerp(0.7, 1.02, treeRng()))
        _q.setFromAxisAngle(UP, treeRng() * Math.PI * 2)
        _m.compose(_v.set(x, y - 0.25, z), _q, _v2.set(width, height, width))
        const light = lerp(0.8, 1.14, treeRng())
        const warm = lerp(-0.08, 0.1, treeRng())
        const tint = new THREE.Color().setRGB(
          light * (1 + warm),
          light * (1 + warm * 0.25),
          light * (1 - warm * 0.9) * lerp(0.82, 1.06, treeRng()),
        )
        trees.push({ species, matrix: _m.clone(), tint })
      }
    }
    addTrees(group, trees, low)

    const bushGeo = assets.geometry('env/bush', bushGeometry)
    const bushMat = assets.material(
      'env/bushMat',
      () =>
        new THREE.MeshStandardMaterial({
          map: treeMassTexture(
            'env/scrubTex',
            vegetationOptions['env/scrubTex'],
          ),
          alphaTest: 0.42,
          side: THREE.DoubleSide,
          roughness: 0.96,
          metalness: 0,
          envMapIntensity: 0.45,
          color: 0xffffff,
        }),
    )
    const bushes = []
    const n = c.samples.length
    for (let clump = 0; clump < 70; clump++) {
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
        if (this._sampleField(_v.x, _v.z).d < 36 || this._inStructure(_v.x, _v.z, 8))
          continue
        _v.y = this.terrainHeightAt(_v.x, _v.z) - 0.3
        this._alongTrack(sm, _q)
        const s = 0.8 + rng() * 0.5
        _m.compose(_v, _q, _v2.set(s, s * (0.62 + rng() * 0.3), s))
        bushes.push(_m.clone())
      }
    }
    if (bushes.length) {
      const bush = instancedMesh(bushGeo, bushMat, bushes, {
        name: 'Bushes',
        castShadow: true,
      })
      group.add(bush)
    }
    return group
  },
  _buildFarLandscape(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'FarLandscape'
    const rng = makeRng(hashSeed('farland'))

    // --- hedgerow field boundaries on the parcel grid ---
    const hedgeGeo = assets.geometry('env/hedgeSeg', hedgeGeometry)
    const hedgeMat = assets.material('env/hedgeMat', () =>
      aerialPerspective(
        new THREE.MeshStandardMaterial({
          map: treeMassTexture(
            'env/hedgeTex',
            vegetationOptions['env/hedgeTex'],
          ),
          alphaTest: 0.42,
          side: THREE.DoubleSide,
          roughness: 0.95,
          metalness: 0,
          envMapIntensity: 0.5,
          color: 0xffffff,
        }),
        { key: 'hedge' },
      ),
    )

    const P = 158 // parcel pitch (matches turfGrade)
    const b = this.bounds
    const x0 = Math.floor((b.minX - 700) / P),
      x1 = Math.ceil((b.maxX + 700) / P)
    const z0 = Math.floor((b.minZ - 700) / P),
      z1 = Math.ceil((b.maxZ + 700) / P)
    const hedges: THREE.Matrix4[] = []
    const layHedge = (ax: number, az: number, bx: number, bz: number): void => {
      const len = Math.hypot(bx - ax, bz - az)
      const dir = Math.atan2(bx - ax, bz - az)
      const steps = Math.floor(len / 4.6)
      let gap = 0
      for (let k = 0; k < steps; k++) {
        const t = k / steps
        if (gap > 0) {
          gap--
          continue
        }
        if (rng() < 0.14) {
          gap = 4 + Math.floor(rng() * 8)
          continue
        }
        const x = lerp(ax, bx, t) + (rng() - 0.5) * 4.5
        const z = lerp(az, bz, t) + (rng() - 0.5) * 4.5
        const f = this._sampleField(x, z)
        if (f.d < 78) continue // keep clear of the circuit
        if (this._inStructure(x, z)) continue
        const dc = Math.hypot(x - this.centre.x, z - this.centre.z)
        // Keep field hedgerows in the flatter valley near the circuit instead of marching across distant mountains.
        if (dc > this.radius + 550) continue
        const y = this.terrainHeightAt(x, z)
        const hx = this.terrainHeightAt(x + 8, z)
        const hz = this.terrainHeightAt(x, z + 8)
        if (Math.hypot(hx - y, hz - y) / 8 > 0.16) continue
        _v.set(x, y - 0.35, z)
        _q.setFromAxisAngle(UP, dir + (rng() - 0.5) * 0.22)
        const s = 0.85 + rng() * 0.45
        _m.compose(_v, _q, _v2.set(s, s * (0.75 + rng() * 0.5), s))
        hedges.push(_m.clone())
      }
    }
    for (let gx = x0; gx <= x1; gx++) {
      const jx = gx * P + (rng() - 0.5) * 24
      if (rng() < 0.5) continue
      layHedge(jx, z0 * P, jx, z1 * P)
    }
    for (let gz = z0; gz <= z1; gz++) {
      const jz = gz * P + (rng() - 0.5) * 24
      if (rng() < 0.5) continue
      layHedge(x0 * P, jz, x1 * P, jz)
    }
    if (hedges.length) {
      const inst = instancedMesh(hedgeGeo, hedgeMat, hedges, {
        name: 'Hedgerows',
        castShadow: true,
      })
      group.add(inst)
    }

    // --- woodland masses ----------------------------------------------------
    const MASS_VARIANTS = 6
    const massGeo = (
      w: number,
      h: number,
      key: string,
      variant: number,
    ): THREE.BufferGeometry =>
      assets.geometry(`env/mass-${key}-${variant}`, () =>
        woodlandGeometry(w, h, variant),
      )
    const massMat = (key: string, o: TreeMassOptions): THREE.Material =>
      assets.material(`env/massMat-${key}`, () =>
        aerialPerspective(
          new THREE.MeshStandardMaterial({
            map: treeMassTexture(`env/massTex-${key}`, o),
            alphaTest: 0.42,
            side: THREE.DoubleSide,
            roughness: 0.94,
            metalness: 0,
            envMapIntensity: 0.62,
            color: 0xffffff,
          }),
          { key: 'mass' },
        ),
      )

    // Dense enclosing woodland wall hugging the slopes right behind the foreground groves.
    const bands: MassBand[] = [
      {
        mode: 'track',
        r0: 110,
        r1: 480,
        n: 420,
        w: 72,
        h: 26,
        key: 'mid',
        tex: vegetationOptions['env/massTex-mid'],
        tone: [0.58, 0.88],
      },
    ]
    const c = this.circuit
    const n = c.samples.length
    let valleyYSum = 0
    for (let i = 0; i < n; i++) valleyYSum += c.samples[i].position.y
    const valleyY = n > 0 ? valleyYSum / n : 0
    for (const bd of bands) {
      const mat = massMat(bd.key, bd.tex)
      const mats: THREE.Matrix4[] = [],
        tints: number[] = []
      let ax = 0,
        az = 0,
        left = 0
      for (let i = 0; i < bd.n; i++) {
        let x, z
        if (left > 0) {
          left--
          x = ax + (rng() - 0.5) * bd.w * 2.4
          z = az + (rng() - 0.5) * bd.w * 2.4
        } else if (bd.mode === 'track') {
          const si = Math.floor(((i + rng()) / bd.n) * n) % n
          const sm = c.samples[si]
          const side = rng() < 0.5 ? -1 : 1
          const out =
            this.corr.barrier[this._ci(si, side)] +
            lerp(bd.r0, bd.r1, Math.pow(rng(), 0.75))
          x =
            sm.position.x +
            sm.right.x * side * out +
            sm.tangent.x * (rng() - 0.5) * 120
          z =
            sm.position.z +
            sm.right.z * side * out +
            sm.tangent.z * (rng() - 0.5) * 120
          ax = x
          az = z
          left = 1 + Math.floor(rng() * 4)
        } else {
          const a = ((i + rng() * 0.85) / bd.n) * Math.PI * 2
          const r = this.radius + lerp(bd.r0, bd.r1, Math.pow(rng(), 0.8))
          x = this.centre.x + Math.cos(a) * r
          z = this.centre.z + Math.sin(a) * r
          ax = x
          az = z
          left = 1 + Math.floor(rng() * 3)
        }
        if (this._sampleField(x, z).d < 160) continue
        if (this._inStructure(x, z)) continue
        const y = this.terrainHeightAt(x, z)
        // Keep woodland cards on the valley floor and foothills so bare peaks
        // never sprout isolated flat billboards on flat summits (where slope ~ 0).
        const maxElev = bd.mode === 'ring' ? 46 : 68
        const elev = y - valleyY
        if (elev > maxElev) continue
        const probe = Math.max(16, bd.w * 0.25)
        const slope =
          Math.hypot(
            this.terrainHeightAt(x + probe, z) -
              this.terrainHeightAt(x - probe, z),
            this.terrainHeightAt(x, z + probe) -
              this.terrainHeightAt(x, z - probe),
          ) /
          (probe * 2)
        // Skip steep mountainsides so cards connect cleanly along the foothills.
        if (slope > (bd.mode === 'ring' ? 0.2 : 0.34)) continue
        // Taper card height gently as the treeline climbs up the foothills.
        const elevT = Math.max(0, Math.min(1, elev / maxElev))
        const taper = 1 - elevT * elevT * 0.38
        _v.set(x, y - bd.h * (0.18 + slope * 0.5), z)
        _q.setFromAxisAngle(
          UP,
          Math.atan2(this.centre.x - x, this.centre.z - z) +
            (rng() - 0.5) * 0.7,
        )
        const s = 0.72 + rng() * 0.66
        _m.compose(_v, _q, _v2.set(s, s * (0.7 + rng() * 0.55) * taper, s))
        mats.push(_m.clone())
        const g = lerp(bd.tone[0], bd.tone[1], Math.pow(rng(), 0.8))
        const hj = (rng() - 0.5) * 2
        tints.push(
          g * (1 + hj * 0.09),
          g * (1 - Math.abs(hj) * 0.02),
          g * (1 - hj * 0.13),
        )
      }
      if (!mats.length) continue
      for (let vi = 0; vi < MASS_VARIANTS; vi++) {
        const sel = []
        for (let i = vi; i < mats.length; i += MASS_VARIANTS) sel.push(i)
        if (!sel.length) continue
        const inst = new THREE.InstancedMesh(
          massGeo(bd.w, bd.h, bd.key, vi),
          mat,
          sel.length,
        )
        const tc = new Float32Array(sel.length * 3)
        sel.forEach((src, k) => {
          inst.setMatrixAt(k, mats[src])
          tc[k * 3] = tints[src * 3]
          tc[k * 3 + 1] = tints[src * 3 + 1]
          tc[k * 3 + 2] = tints[src * 3 + 2]
        })
        inst.instanceColor = new THREE.InstancedBufferAttribute(tc, 3)
        inst.instanceMatrix.needsUpdate = true
        inst.instanceColor.needsUpdate = true
        inst.name = `Woodland-${bd.key}-${vi}`
        group.add(inst)
      }
    }
    setShadows(group, false, false)
    return group
  },
  _buildDistantBuildings(this: Environment, terrain: TerrainGrid): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Skyline'
    const rng = makeRng(hashSeed('environment/buildings'))

    const facade = assets.texture('env/facade', facadeTexture.create)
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

    const isStreet = !!this.circuit.track?.street
    const bands: CityBand[] = isStreet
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
            this._sampleField(x[i], z[j]).d < 220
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

    for (let bi = 0; bi < bands.length; bi++) {
      const b = bands[bi]
      const buckets = new Map<number, { m: THREE.Matrix4[]; c: number[] }>()
      for (let i = 0; i < b.n; i++) {
        const kind = b.kinds[Math.floor(rng() * b.kinds.length)]
        if (b.mode === 'track') {
          const si = Math.floor(((i + rng()) / b.n) * nS) % nS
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
          const a = ((i + rng() * 0.9) / b.n) * Math.PI * 2
          const r = this.radius + lerp(b.r0, b.r1, Math.pow(rng(), 0.7))
          _v.set(
            this.centre.x + Math.cos(a) * r,
            0,
            this.centre.z + Math.sin(a) * r,
          )
        }
        const s = lerp(b.s0, b.s1, Math.pow(rng(), 1.4))
        _v2.set(
          s * (0.82 + rng() * 0.42),
          s * (0.78 + rng() * 0.55),
          s * (0.82 + rng() * 0.42),
        )
        _q.setFromAxisAngle(UP, rng() * Math.PI * 2)
        _m.compose(_v, _q, _v2)
        const g = b.tone[0] + rng() * b.tone[1]
        const cool = 0.94 + rng() * 0.16
        const geometry = cityGeometry(kind)
        if (!geometry.boundingBox) geometry.computeBoundingBox()
        const bounds = geometry.boundingBox!
        footprint.copy(bounds).applyMatrix4(_m)
        const height = levelPlot(footprint)
        if (height === undefined) continue
        _v.y = height - 0.03
        _m.setPosition(_v)
        let list = buckets.get(kind)
        if (!list) buckets.set(kind, (list = { m: [], c: [] }))
        list.m.push(_m.clone())

        list.c.push(g * (2.0 - cool) * 0.98, g, g * cool)
      }
      for (const [kind, list] of buckets) {
        const inst = instancedMesh(cityGeometry(kind), mat, list.m, {
          name: `City${bi}-${kind}`,
          colours: list.c,
        })
        group.add(inst)
      }
    }
    positions.needsUpdate = true
    mesh.geometry.computeVertexNormals()
    mesh.geometry.computeBoundingBox()
    mesh.geometry.computeBoundingSphere()
    setShadows(group, false, false)
    return group
  },
}
