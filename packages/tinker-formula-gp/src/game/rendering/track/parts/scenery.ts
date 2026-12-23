import { surfaceOptions } from '../../textures/surfaceOptions'
import { vegetationOptions } from '../../textures/vegetationOptions'
import { grassBlade } from 'tinker-share/textures/terrain/grassBlade'
import { facade as facadeTexture } from 'tinker-share/textures/scenic/facade'
import type { TreeMassOptions } from 'tinker-share/textures/terrain/treeMass'
import { grassTuft } from 'tinker-share/shaders/environment/grassTuft'
import { bushGeometry } from 'tinker-share/models/environments/vegetation/bush'
import { hedgeGeometry } from 'tinker-share/models/environments/vegetation/hedge'
import { woodlandGeometry } from 'tinker-share/models/environments/vegetation/woodland'
import { grassClumpGeometry } from 'tinker-share/models/environments/vegetation/grassClump'
import {
  parkedCarGeometry,
  coachGeometry,
} from 'tinker-share/models/vehicles/traffic'
import { buildingGeometry } from 'tinker-share/models/environments/city'
/**
 * Vegetation, the spectator estate, the far landscape and the distant buildings.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { concrete } from 'tinker-share/textures/road/concrete'
import { makeRng, hashSeed } from 'tinker-share/lib/textures/noise'
import { setRepeat, cloneMaps } from 'tinker-share/lib/textures/surface'

import { setShadows } from 'tinker-share/lib/models/shadow'

import { clamp, lerp } from 'tinker-share/lib/math'
import {
  type CityBand,
  type MassBand,
  _col,
  _m,
  _one,
  _q,
  _v,
  _v2,
} from '../environment/common'
import { UP } from '../circuit/layout'

import { aerialPerspective, treeMassTexture } from '../environment/foliage'
import { addTrees } from '../environment/trees'
import type { Environment } from '../environment'
import { sampleTerrainHeight, terrainCell, type TerrainGrid } from './terrain'

const MAX_PLOT_EARTHWORK = 28 // metres, skip sites that would cut deeply into a hillside

export const sceneryPart = {
  _buildGrassTufts(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'GrassCards'
    if (this.detail === 'low') return group
    const c = this.circuit
    const n = c.samples.length
    const rng = this.rng
    const tex = assets.texture('env/blade', () =>
      grassBlade.create({ key: 'env/blade', dry: 0.34 }),
    )
    const FADE = new THREE.Vector2(26, 52)

    const card = grassClumpGeometry()

    const TOTAL = this.detail === 'medium' ? 46000 : 132000
    const CH = 40
    const perChunk = Math.ceil(TOTAL / CH)
    for (let ch = 0; ch < CH; ch++) {
      const mats: THREE.Matrix4[] = [],
        tints: number[] = [],
        phases: number[] = [],
        wins: number[] = []
      for (let k = 0; k < perChunk; k++) {
        const i = Math.floor(((ch + rng()) / CH) * n) % n
        const sm = c.samples[i]
        const side = rng() < 0.5 ? -1 : 1
        const ix = this._ci(i, side)
        if (this.corr.skip[ix]) continue
        const inner = c.halfWidth + 1.15 + this.corr.runoff[ix]
        const barrier = this.corr.barrier[ix]
        const vergeOuter = barrier + this.corr.tail[ix]
        if (vergeOuter - inner < 1.2) continue
        const roll = rng()
        const foot = roll < 0.14
        const beyond = !foot && roll > 0.9
        // The cure for the seam is to break its SILHOUETTE: a band of short
        // blades straddling the verge edge.
        const seam = !foot && !beyond && roll > 0.72
        let lat: number, tall: boolean
        if (foot) {
          lat = side * (barrier - 0.55 - rng() * 0.9)
          tall = true
        } else if (seam) {
          lat = side * (inner + (rng() - 0.58) * 0.8)
          tall = false
        } else if (beyond) {
          lat = side * (vergeOuter + Math.pow(rng(), 1.7) * 20)
          tall = rng() < 0.35
        } else {
          const t = Math.pow(rng(), 0.7)
          lat = side * lerp(inner + 0.3, vergeOuter - 0.4, t)
          tall = false
        }
        _v.copy(sm.position).addScaledVector(sm.right, lat)
        _v.addScaledVector(sm.tangent, (rng() - 0.5) * c.step * 2.4)
        _v.y =
          (beyond
            ? this.terrainHeightAt(_v.x, _v.z)
            : this._vergeY(i, side, lat)) - 0.045
        _q.setFromAxisAngle(UP, rng() * Math.PI * 2)
        const sc =
          (tall ? 0.95 : seam ? 0.52 : 0.66) + rng() * (tall ? 0.75 : 0.78)
        _m.compose(
          _v,
          _q,
          _v2.set(sc, sc * (tall ? 1.3 : 0.82) * (0.78 + rng() * 0.5), sc),
        )
        mats.push(_m.clone())
        // Window into the blade atlas: ~1/6 of it, mirrored half the time.
        const u0 = rng() * (1 - 0.17)
        const flip = rng() < 0.5
        wins.push(flip ? u0 + 0.17 : u0, flip ? u0 : u0 + 0.17)
        const v = 0.8 + rng() * 0.42
        tints.push(v * (0.96 + rng() * 0.12), v, v * (0.9 + rng() * 0.14))
        phases.push(rng())
      }
      if (!mats.length) continue
      const g = card.clone()
      g.setAttribute(
        'aTint',
        new THREE.InstancedBufferAttribute(new Float32Array(tints), 3),
      )
      g.setAttribute(
        'aPhase',
        new THREE.InstancedBufferAttribute(new Float32Array(phases), 1),
      )
      g.setAttribute(
        'aWin',
        new THREE.InstancedBufferAttribute(new Float32Array(wins), 2),
      )
      const uT = { value: 0 }
      this.animated.push(uT)
      const inst = new THREE.InstancedMesh(
        g,
        new THREE.ShaderMaterial({
          uniforms: Object.assign({}, THREE.UniformsLib.fog, {
            uMap: { value: tex },
            uLight: { value: new THREE.Color(1.0, 1.0, 0.98) },
            uTurf: { value: new THREE.Color(0x57634e) },
            uTurfDry: { value: new THREE.Color(0x6f755c) },
            uFade: { value: FADE },
            uTime: uT,
          }),
          vertexShader: grassTuft.vertexShader,
          fragmentShader: grassTuft.fragmentShader,
          side: THREE.DoubleSide,
          fog: true,
        }),
        mats.length,
      )
      mats.forEach((m, i) => inst.setMatrixAt(i, m))
      inst.instanceMatrix.needsUpdate = true
      inst.computeBoundingSphere()
      inst.userData.fadeDepth = FADE.y
      group.add(inst)
    }
    return group
  },
  _buildTrees(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Trees'
    const c = this.circuit
    const rng = this.rng

    const low = this.detail === 'low'
    const trees: Parameters<typeof addTrees>[1] = []
    const treeRng = makeRng(hashSeed('trackside-groves'))
    const groveCount = low ? 90 : 260
    for (let i = 0; i < groveCount; i++) {
      const si = Math.floor(((i + treeRng()) / groveCount) * c.samples.length)
      const sample = c.samples[si]
      const side = treeRng() < 0.5 ? -1 : 1
      const setback =
        this.corr.barrier[this._ci(si, side)] + lerp(105, 340, treeRng() ** 1.6)
      const centreX = sample.position.x + sample.right.x * side * setback
      const centreZ = sample.position.z + sample.right.z * side * setback
      const count = 3 + Math.floor(treeRng() * 4)
      for (let j = 0; j < count; j++) {
        const angle = ((j + treeRng() * 0.65) / count) * Math.PI * 2
        const radius = lerp(5, 21, treeRng())
        const x = centreX + Math.cos(angle) * radius
        const z = centreZ + Math.sin(angle) * radius
        if (this._sampleField(x, z).d < 100 || this._inStructure(x, z, 12))
          continue
        const species = treeRng() < 0.62 ? 'oak' : 'ash'
        const height = lerp(0.78, 1.55, treeRng())
        const width =
          height *
          (species === 'oak'
            ? lerp(0.95, 1.35, treeRng())
            : lerp(0.7, 1, treeRng()))
        _q.setFromAxisAngle(UP, treeRng() * Math.PI * 2)
        _m.compose(
          _v.set(x, this.terrainHeightAt(x, z) - 0.2, z),
          _q,
          _v2.set(width, height, width),
        )
        const light = lerp(0.85, 1.14, treeRng())
        const tint = new THREE.Color().setRGB(
          light,
          light,
          light * lerp(0.84, 1.08, treeRng()),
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
        _v.y = this.terrainHeightAt(_v.x, _v.z) - 0.3
        this._alongTrack(sm, _q)
        const s = 0.8 + rng() * 0.5
        _m.compose(_v, _q, _v2.set(s, s * (0.62 + rng() * 0.3), s))
        bushes.push(_m.clone())
      }
    }
    if (bushes.length) {
      const bush = new THREE.InstancedMesh(bushGeo, bushMat, bushes.length)
      bush.name = 'Bushes'
      bush.castShadow = true
      bushes.forEach((m, i) => bush.setMatrixAt(i, m))
      bush.instanceMatrix.needsUpdate = true
      group.add(bush)
    }
    return group
  },
  _buildSpectatorEstate(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'SpectatorEstate'
    if (this.detail === 'low') return group
    const c = this.circuit
    const n = c.samples.length
    const rng = makeRng(hashSeed('estate'))

    const carGeo = assets.geometry('env/parkcar', parkedCarGeometry)
    const coachGeo = assets.geometry('env/coach', coachGeometry)
    const bodyMat = assets.material(
      'env/parkBody',
      () =>
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          color: 0xffffff,
          roughness: 0.42,
          metalness: 0.12,
          envMapIntensity: 1.0,
        }),
    )
    const PAINT = [
      0xd8dade, 0xd8dade, 0xc2c6c9, 0xa8adb1, 0x8e9397, 0x5d6367, 0x2f3336,
      0x24262a, 0x8f2f31, 0x2c4b76, 0x37503a, 0x7b6b4c, 0xb0562c, 0x3f3f52,
    ]

    const cars: THREE.Matrix4[] = [],
      coaches: THREE.Matrix4[] = [],
      tints: number[] = [],
      ctints: number[] = []
    const LOTS = 30
    for (let l = 0; l < LOTS; l++) {
      const i = Math.floor(((l + 0.35 + rng() * 0.3) / LOTS) * n) % n
      const side = rng() < 0.5 ? -1 : 1
      const ix = this._ci(i, side)
      if (this.corr.skip[ix]) continue
      const sm = c.samples[i]
      const out = this.corr.barrier[ix] + 46 + rng() * 120
      const yaw = rng() * Math.PI * 2
      const ca = Math.cos(yaw),
        sa = Math.sin(yaw)
      const cx =
        sm.position.x +
        sm.right.x * side * out +
        sm.tangent.x * (rng() - 0.5) * 90
      const cz =
        sm.position.z +
        sm.right.z * side * out +
        sm.tangent.z * (rng() - 0.5) * 90
      const coach = l % 4 === 3
      const rows = coach ? 2 : 3 + Math.floor(rng() * 3)
      const per = coach
        ? 5 + Math.floor(rng() * 4)
        : 14 + Math.floor(rng() * 12)
      const pitch = coach ? 4.4 : 2.62
      const rowGap = coach ? 15.5 : 6.05
      for (let r = 0; r < rows; r++) {
        for (let k = 0; k < per; k++) {
          const u = (k - (per - 1) / 2) * pitch + (rng() - 0.5) * 0.2
          const vv = (r - (rows - 1) / 2) * rowGap + (rng() - 0.5) * 0.5
          const x = cx + ca * u - sa * vv
          const z = cz + sa * u + ca * vv
          const f = this._sampleField(x, z)
          if (f.d < 38 || this._inStructure(x, z, coach ? 8 : 3)) continue
          _v.set(x, this.terrainHeightAt(x, z) - 0.05, z)
          _q.setFromAxisAngle(
            UP,
            yaw + (r % 2 ? 0 : Math.PI) + (rng() - 0.5) * 0.06,
          )
          _m.compose(_v, _q, _one)
          if (coach) {
            coaches.push(_m.clone())
            const g = 0.72 + rng() * 0.26
            ctints.push(g, g * (0.98 + rng() * 0.04), g * (0.96 + rng() * 0.08))
          } else {
            cars.push(_m.clone())
            _col.set(PAINT[Math.floor(rng() * PAINT.length)])
            tints.push(_col.r, _col.g, _col.b)
          }
        }
      }
    }

    for (const [geo, list, tint, name] of [
      [carGeo, cars, tints, 'ParkedCars'],
      [coachGeo, coaches, ctints, 'Coaches'],
    ] as const) {
      if (!list.length) continue
      const inst = new THREE.InstancedMesh(geo, bodyMat, list.length)
      inst.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(tint),
        3,
      )
      list.forEach((m, k) => inst.setMatrixAt(k, m))
      inst.instanceMatrix.needsUpdate = true
      inst.instanceColor.needsUpdate = true
      inst.castShadow = true
      inst.name = name
      group.add(inst)
    }
    return group
  },
  _buildFarLandscape(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'FarLandscape'
    const rng = makeRng(hashSeed('farland'))

    // --- hedgerow field boundaries, on the same 165 m grid as the parcels ----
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
        if (rng() < 0.05) {
          gap = 2 + Math.floor(rng() * 5)
          continue
        }
        const x = lerp(ax, bx, t) + (rng() - 0.5) * 2.4
        const z = lerp(az, bz, t) + (rng() - 0.5) * 2.4
        const f = this._sampleField(x, z)
        if (f.d < 78) continue // keep clear of the circuit
        if (this._inStructure(x, z)) continue
        const dc = Math.hypot(x - this.centre.x, z - this.centre.z)
        if (dc > this.radius + 1500) continue
        _v.set(x, this.terrainHeightAt(x, z) - 0.35, z)
        _q.setFromAxisAngle(UP, dir + (rng() - 0.5) * 0.1)
        const s = 0.85 + rng() * 0.45
        _m.compose(_v, _q, _v2.set(s, s * (0.75 + rng() * 0.5), s))
        hedges.push(_m.clone())
      }
    }
    for (let gx = x0; gx <= x1; gx++) {
      const jx = gx * P + (rng() - 0.5) * 14
      if (rng() < 0.14) continue
      layHedge(jx, z0 * P, jx, z1 * P)
    }
    for (let gz = z0; gz <= z1; gz++) {
      const jz = gz * P + (rng() - 0.5) * 14
      if (rng() < 0.14) continue
      layHedge(x0 * P, jz, x1 * P, jz)
    }
    if (hedges.length) {
      const inst = new THREE.InstancedMesh(hedgeGeo, hedgeMat, hedges.length)
      hedges.forEach((m, i) => inst.setMatrixAt(i, m))
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = true
      inst.name = 'Hedgerows'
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

    // The EZ-Tree groves fill the foreground; cards only fill the distant horizon.
    const bands: MassBand[] = [
      {
        mode: 'track',
        r0: 380,
        r1: 1250,
        n: 300,
        w: 78,
        h: 21,
        key: 'mid',
        tex: vegetationOptions['env/massTex-mid'],
        tone: [0.62, 0.86],
      },
      {
        mode: 'ring',
        r0: 900,
        r1: 3400,
        n: 240,
        w: 132,
        h: 38,
        key: 'far',
        tex: vegetationOptions['env/massTex-far'],
        tone: [0.68, 0.92],
      },
    ]
    const c = this.circuit
    const n = c.samples.length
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
        if (this._sampleField(x, z).d < 400) continue
        if (this._inStructure(x, z)) continue
        _v.set(x, this.terrainHeightAt(x, z) - bd.h * 0.06, z)
        _q.setFromAxisAngle(
          UP,
          Math.atan2(this.centre.x - x, this.centre.z - z) +
            (rng() - 0.5) * 0.7,
        )
        const s = 0.72 + rng() * 0.66
        _m.compose(_v, _q, _v2.set(s, s * (0.7 + rng() * 0.55), s))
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
    const cityMaps = assets.get('env/cityMaps', () =>
      setRepeat(cloneMaps(concrete.create(surfaceOptions.city)), 1, 1),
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

    const bands: CityBand[] = [
      {
        mode: 'track',
        kinds: [2, 7, 3, 6, 2, 6, 4],
        n: 130,
        r0: 260,
        r1: 1050,
        s0: 0.72,
        s1: 1.2,
        tone: [0.16, 0.34],
      },
      {
        mode: 'ring',
        kinds: [2, 2, 3, 4, 6, 7],
        n: 120,
        r0: 320,
        r1: 900,
        s0: 0.75,
        s1: 1.3,
        tone: [0.2, 0.36],
      },
      {
        mode: 'ring',
        kinds: [0, 1, 2, 0, 5, 3, 6],
        n: 170,
        r0: 800,
        r1: 1900,
        s0: 0.8,
        s1: 1.55,
        tone: [0.28, 0.4],
      },
      {
        mode: 'ring',
        kinds: [5, 1, 0, 5, 1],
        n: 110,
        r0: 1700,
        r1: 3600,
        s0: 1.35,
        s1: 2.6,
        tone: [0.4, 0.4],
      },
    ]
    const c = this.circuit
    const nS = c.samples.length
    const { mesh, x, z } = terrain
    const positions = mesh.geometry.getAttribute('position')
    const reserved = new Uint8Array(positions.count)
    const footprint = new THREE.Box3()

    const levelPlot = (bounds: THREE.Box3): number | undefined => {
      // Level every triangle beneath the footprint. Adjacent triangles form
      // the transition to the hillside, so there is no separate slab or seam.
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
            this._sampleField(x[i], z[j]).d < 150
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
        const inst = new THREE.InstancedMesh(
          cityGeometry(kind),
          mat,
          list.m.length,
        )
        inst.instanceColor = new THREE.InstancedBufferAttribute(
          new Float32Array(list.c),
          3,
        )
        list.m.forEach((m, i) => inst.setMatrixAt(i, m))
        inst.instanceMatrix.needsUpdate = true
        inst.instanceColor.needsUpdate = true
        inst.name = `City${bi}-${kind}`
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
