/** Track signage, marshal posts, timing towers and trackside furniture. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  signPostGeometry,
  signPostMaterial,
} from 'tinker-share/models/environments/trackside/signPost'
import {
  marshalPostGeometry,
  marshalPostMaterial,
  marshalPostSign,
  MARSHAL_FLAG,
  MARSHAL_POST_FOOTPRINT,
} from 'tinker-share/models/environments/trackside/marshalPost'
import { timingTowerGeometry } from 'tinker-share/models/environments/trackside/timingTower'
import { pylonGeometry } from 'tinker-share/models/environments/trackside/pylon'
import {
  floodlightHaloGeometry,
  floodlightHaloMaterial,
  floodlightPanelGeometry,
  floodlightPanelMaterial,
  floodlightTowerGeometry,
  floodlightTowerMaterial,
} from 'tinker-share/models/environments/trackside/floodlight'
import {
  recoveryCraneGeometry,
  recoveryCraneMaterial,
} from 'tinker-share/models/environments/trackside/recoveryCrane'
import {
  marshalCabinGeometry,
  marshalCabinMaterial,
} from 'tinker-share/models/environments/trackside/marshalCabin'
import {
  marqueeGeometry,
  marqueeMaterial,
} from 'tinker-share/models/environments/trackside/marquee'
import {
  ferrisWheel,
  ferrisWheelGeometry,
  ferrisWheelGeometryKey,
  FERRIS_WHEEL_FOOTPRINT,
} from 'tinker-share/models/environments/trackside/ferrisWheel'
import { logisticsWarehouse } from 'tinker-share/models/environments/buildings'
import {
  hotel,
  hotelFootprint,
  hotelKindCount,
  hotelPaletteCount,
} from 'tinker-share/models/environments/buildings/hotel'
import { parkingLot } from 'tinker-share/models/environments/city/parkingLot'
import { teamReception } from 'tinker-share/models/environments/pitlane'
import {
  teamGarage,
  teamGarageFootprint,
} from 'tinker-share/models/environments/pitlane/teamGarage'
import { tyreStackPart } from 'tinker-share/models/environments/barriers/tyreStack'
import { towerMaterial } from 'tinker-share/models/environments/trackside/share/materials'

import {
  type FlagPlacement,
  type SignFace,
  instancedMesh,
  _m,
  _one,
  _q,
  _qb,
  _v,
  _v2,
  _v3,
} from '../environment/common'
import { UP } from '../../circuit/layout'

import {
  brakingDistances,
  detectionSign,
  startSign,
  distanceSign,
} from '../environment/signTextures'
import type { Environment } from '../environment'
import {
  Foundations,
  SERVICE_BUILDING_FOOTPRINTS,
  surveyPlot,
} from './foundations'
import { setSceneryLevels } from '../sceneryLod'

// Keep fixed structures upright even where the road climbs or descends.
function levelFacing(right: THREE.Vector3, side: number) {
  return new THREE.Quaternion().setFromAxisAngle(
    UP,
    Math.atan2(-side * right.x, -side * right.z),
  )
}

export const signagePart = {
  _buildSignage(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'Signage'
    const n = c.samples.length

    const drsDetect = detectionSign()
    const drsStart = startSign()
    const distBoards = brakingDistances.map(distanceSign)

    const boardWidth = (wide: boolean) => (wide ? 2.8 : 1.5)
    const groups = new Map<string, SignFace>()
    const posts: FlagPlacement[] = []
    const add = (
      tex: THREE.Texture,
      key: string,
      s: number,
      side: number,
      wide: boolean,
    ): void => {
      const i = c.sampleIndex(s)
      const sm = c.samples[i]
      if (this.corr.skip[this._ci(i, side)]) return
      const lat =
        side *
        Math.min(this.corr.barrier[this._ci(i, side)] - 1.2, c.halfWidth + 11)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      if (
        this._sampleField(_v.x, _v.z).d < c.halfWidth + 2.5 ||
        this._inStructure(_v.x, _v.z, 3)
      )
        return
      _v.y = this._vergeY(i, side, lat)
      // Face oncoming drivers (-tangent) while staying upright on slopes.
      const q = new THREE.Quaternion().setFromAxisAngle(
        UP,
        Math.atan2(-sm.tangent.x, -sm.tangent.z),
      )
      let g = groups.get(key)
      if (!g) groups.set(key, (g = { tex, wide, list: [] }))
      g.list.push({ p: _v.clone(), q })
      posts.push({ p: _v.clone(), q })
      const halfWidth = boardWidth(wide) / 2
      const a = _v2.set(-halfWidth, 0, 0).applyQuaternion(q).add(_v)
      const b = _v3.set(halfWidth, 0, 0).applyQuaternion(q).add(_v)
      this.barrierContacts.add(a.x, a.z, b.x, b.z, 0.05)
    }

    for (const z of c.drsZones) {
      for (const side of [-1, 1]) {
        add(drsDetect, 'drsDetect', z.detectS, side, true)
        add(drsStart, 'drsStart', z.startS, side, true)
      }
    }
    let lastBoardI = -1e9
    for (let i = 0; i < n; i++) {
      const k = Math.abs(c.samples[i].curvature)
      const prev = Math.abs(c.samples[(i - 26 + n) % n].curvature)
      if (k <= 0.0075 || prev >= 0.0018) continue
      if ((i - lastBoardI) * c.step < 240) continue
      lastBoardI = i
      const side = c.samples[i].curvature > 0 ? -1 : 1
      distBoards.forEach((tex, bi) =>
        add(tex, `d${bi}`, c.wrapS(i * c.step - (50 + bi * 50)), side, false),
      )
    }

    for (const [key, g] of groups) {
      const geo = new THREE.PlaneGeometry(
        boardWidth(g.wide),
        g.wide ? 1.4 : 1.5,
      )
      geo.translate(0, g.wide ? 2.3 : 2.0, 0.058)
      const mat = assets.material(
        `env/sign-${key}`,
        () =>
          new THREE.MeshStandardMaterial({
            map: g.tex,
            roughness: 0.42,
            metalness: 0.05,
            side: THREE.DoubleSide,
            envMapIntensity: 0.9,
          }),
      )
      const inst = instancedMesh(
        geo,
        mat,
        g.list.map((o) => new THREE.Matrix4().compose(o.p, o.q, _one)),
        { castShadow: true, receiveShadow: true },
      )
      group.add(inst)
    }

    if (posts.length) {
      const postGeo = assets.geometry('env/signpost', signPostGeometry)
      const postMat = assets.material('env/signpost', signPostMaterial)
      const inst = instancedMesh(
        postGeo,
        postMat,
        posts.map((o) => new THREE.Matrix4().compose(o.p, o.q, _one)),
        { castShadow: true, receiveShadow: true },
      )
      group.add(inst)
    }
    return group
  },
  _buildMarshalPosts(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'MarshalPosts'
    const foundations = new Foundations()

    const detail = this.detail === 'low' ? 'low' : 'high'
    const postGeo = assets.geometry('env/marshal/' + detail, () =>
      marshalPostGeometry(detail),
    )
    const mat = assets.material('env/marshalMat', marshalPostMaterial)

    const count = Math.max(14, Math.floor(c.length / 165))
    const mats: THREE.Matrix4[] = [],
      flags: FlagPlacement[] = []
    const rngM = this.rngFor('marshal-crew')
    for (let i = 0; i < count; i++) {
      const s = c.wrapS((i + 0.35) * (c.length / count))
      const idx = c.sampleIndex(s)
      const sm = c.samples[idx]
      const side = i % 2 ? 1 : -1
      if (this.corr.skip[this._ci(idx, side)]) continue
      const lat = side * (this._outerBarrierWidth(idx, side) + 9.0)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      const q = levelFacing(sm.right, side)
      if (!foundations.place(this, _v, q, MARSHAL_POST_FOOTPRINT, 2)) continue
      _m.compose(_v, q, _one)
      mats.push(_m.clone())
      flags.push({ p: _v.clone(), q, cell: i % 2 })
      for (let j = 0; j < 3; j++) {
        const off = new THREE.Vector3(
          (j - 1) * 1.25 + (rngM() - 0.5) * 0.6,
          0,
          0.95 + rngM() * 0.5,
        )
          .applyQuaternion(q)
          .add(_v)
        if (!this.isSiteClear(off.x, off.z, 0.8, 0.25)) continue
        off.y = this.surfaceHeightAt(off.x, off.z, sm.position.y)
        this._person(
          off,
          q,
          j === 1 ? 0xd9531e : 0xe8681f,
          [2, 0, 4, 6, 7][j === 2 ? 0 : 1 + Math.floor(rngM() * 4)],
          (rngM() - 0.5) * 1.6,
        )
      }
    }
    const inst = instancedMesh(postGeo, mat, mats, {
      castShadow: true,
      receiveShadow: true,
    })
    inst.name = 'MarshalBooths'
    group.add(inst)
    if (mats.length && detail === 'high') {
      const sign = marshalPostSign()
      group.add(
        instancedMesh(sign.geometry, sign.material, mats, {
          name: 'MarshalPostSigns',
        }),
      )
    }
    if (flags.length) {
      // Preserve instance order for the sector flag updates in RaceSession.
      const { width, height, x, y, z } = MARSHAL_FLAG
      const field = this._flagField(flags, width, height, x, y, 2, z)
      field.name = 'MarshalFlags'
      group.add(field)
    }
    foundations.attach(group)
    return group
  },
  _buildTowers(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'Towers'
    const foundations = new Foundations()

    /**
     * Broadcast camera scaffold: galvanised tube (mid grey, ~0.42 albedo), dark
     * ply deck, open guard rail and a black shade canopy, so an 11 m tower does
     * not read as a bright solid slab from 200 m.
     */
    const tvGeo = assets.geometry('env/tvtower', timingTowerGeometry)
    const metalMat = assets.material('env/towerMat', towerMaterial)

    const tvSpots = [
      0.05, 0.12, 0.2, 0.26, 0.33, 0.4, 0.47, 0.54, 0.61, 0.68, 0.75, 0.82,
      0.89, 0.96,
    ]
    const tvM: THREE.Matrix4[] = []
    tvSpots.forEach((f, i) => {
      const idx = c.sampleIndex(f * c.length)
      const sm = c.samples[idx]
      const side = i % 2 ? 1 : -1
      if (this.corr.skip[this._ci(idx, side)]) return
      const lat = side * (this.corr.barrier[this._ci(idx, side)] + 9.5)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      const q = levelFacing(sm.right, side)
      if (!foundations.place(this, _v, q, { width: 2.6, depth: 2.6 }, 2)) return
      _m.compose(_v, q, _one)
      tvM.push(_m.clone())
    })
    if (tvM.length) {
      const tv = instancedMesh(tvGeo, metalMat, tvM, {
        name: 'Towers-camera',
        castShadow: true,
        receiveShadow: true,
      })
      group.add(tv)
    }

    const pylonGeo = assets.geometry('env/pylon', pylonGeometry)
    const pylonSpots = [0.05, 0.17, 0.28, 0.39, 0.5, 0.62, 0.74, 0.86, 0.95]
    const pylons = new THREE.InstancedMesh(
      pylonGeo,
      metalMat,
      pylonSpots.length,
    )
    pylons.name = 'Towers-pylon'
    pylons.castShadow = pylons.receiveShadow = true
    let pylonCount = 0
    pylonSpots.forEach((f, i) => {
      const idx = c.sampleIndex(f * c.length)
      const sm = c.samples[idx]
      const side = i % 3 === 0 ? -1 : 1
      const lat = side * (this.corr.barrier[this._ci(idx, side)] + 24)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      const q = levelFacing(sm.right, side)
      if (!foundations.place(this, _v, q, { width: 2.5, depth: 2.5 }, 2)) return
      _m.compose(_v, q, _one)
      pylons.setMatrixAt(pylonCount++, _m)
    })
    pylons.count = pylonCount
    pylons.instanceMatrix.needsUpdate = true
    group.add(pylons)

    // Trackside louvered floodlight towers inspired by f1-rain-race.
    const lightDetail = this.detail === 'low' ? 'low' : 'high'
    const lightTowerGeo = assets.geometry(`env/floodlight/${lightDetail}`, () =>
      floodlightTowerGeometry(undefined, lightDetail),
    )
    const lightPanelGeo = assets.geometry('env/floodlightPanel', () =>
      floodlightPanelGeometry(),
    )
    const lightHaloGeo = assets.geometry('env/floodlightHalo', () =>
      floodlightHaloGeometry(),
    )
    const lightTowerMat = assets.material(
      'env/floodlightMat',
      floodlightTowerMaterial,
    )
    const lightPanelMat = assets.material(
      'env/floodlightPanelMat',
      floodlightPanelMaterial,
    )
    const lightHaloMat = assets.material(
      'env/floodlightHaloMat',
      floodlightHaloMaterial,
    )
    this.floodlightMats = { panel: lightPanelMat, halo: lightHaloMat }
    const lightCount = Math.max(12, Math.floor(c.length / 190))
    const lightMats: THREE.Matrix4[] = []
    for (let i = 0; i < lightCount; i++) {
      const idx = c.sampleIndex(((i + 0.5) / lightCount) * c.length)
      const sm = c.samples[idx]
      const side = i % 2 ? 1 : -1
      if (this.corr.skip[this._ci(idx, side)]) continue
      const lat = side * (this.corr.barrier[this._ci(idx, side)] + 9.2)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      const q = levelFacing(sm.right, side)
      if (!foundations.place(this, _v, q, { width: 1.2, depth: 1.2 }, 2))
        continue
      _m.compose(_v, q, _one)
      lightMats.push(_m.clone())
      this.floodlightSpots.push(
        _v
          .clone()
          .addScaledVector(sm.right, -side * 2)
          .add(new THREE.Vector3(0, 16.5, 0)),
      )
    }
    if (lightMats.length) {
      group.add(
        instancedMesh(lightTowerGeo, lightTowerMat, lightMats, {
          name: 'Towers-floodlight',
          castShadow: true,
          receiveShadow: true,
        }),
      )
      group.add(
        instancedMesh(lightPanelGeo, lightPanelMat, lightMats, {
          name: 'Towers-floodlightPanel',
          castShadow: false,
        }),
      )
      group.add(
        instancedMesh(lightHaloGeo, lightHaloMat, lightMats, {
          name: 'Towers-floodlightHalo',
          castShadow: false,
        }),
      )
    }

    // Trackside recovery cranes stationed outside high-speed zones (inspired by f1-rain-race).
    const craneGeo = assets.geometry(
      'env/recoveryCrane/high',
      recoveryCraneGeometry,
    )
    const craneMat = assets.material(
      'env/recoveryCraneMat',
      recoveryCraneMaterial,
    )
    const craneSpots = [0.22, 0.56, 0.84]
    const craneMats: THREE.Matrix4[] = []
    craneSpots.forEach((f, i) => {
      const idx = c.sampleIndex(f * c.length)
      const sm = c.samples[idx]
      const side = i % 2 ? -1 : 1
      if (this.corr.skip[this._ci(idx, side)]) return
      const lat = side * (this.corr.barrier[this._ci(idx, side)] + 10.5)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      const q = levelFacing(sm.right, side)
      if (!foundations.place(this, _v, q, { width: 7, depth: 11 }, 2)) return
      _m.compose(_v, q, _one)
      craneMats.push(_m.clone())
    })
    if (craneMats.length) {
      group.add(
        instancedMesh(craneGeo, craneMat, craneMats, {
          name: 'Towers-recoveryCrane',
          castShadow: true,
          receiveShadow: true,
        }),
      )
    }
    foundations.attach(group)
    return group
  },
  _buildLandmarks(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Landmarks'
    const foundations = new Foundations()
    for (const landmark of this.circuit.track?.landmarks ?? []) {
      if (landmark.kind !== 'ferris-wheel') continue
      const sample = this.circuit.sampleAt(landmark.s)
      const side = Math.sign(landmark.lateral) || 1
      const origin = sample.position
        .clone()
        .addScaledVector(sample.right, landmark.lateral)
      const rotation = levelFacing(sample.right, side)
      if (landmark.yaw !== undefined)
        rotation.multiply(
          new THREE.Quaternion().setFromAxisAngle(
            UP,
            THREE.MathUtils.degToRad(landmark.yaw),
          ),
        )
      const site = surveyPlot(
        this,
        origin,
        rotation,
        FERRIS_WHEEL_FOOTPRINT,
        2,
        2.5,
      )
      if (!site) continue
      origin.y = site.top
      foundations.add(origin, rotation, FERRIS_WHEEL_FOOTPRINT, site.bottom)
      const model = ferrisWheel.create({ detail: this.detail }).root
      model.name = 'FerrisWheel'
      const mesh = model.children[0]
      if (this.detail === 'high' && mesh instanceof THREE.Mesh) {
        setSceneryLevels(mesh, {
          distances: [230, 500],
          geometries: [
            mesh.geometry,
            ...(['medium', 'low'] as const).map((detail) =>
              assets.geometry(ferrisWheelGeometryKey(detail), () =>
                ferrisWheelGeometry(detail),
              ),
            ),
          ],
          level: 0,
        })
      }
      model.position.copy(origin)
      model.quaternion.copy(rotation)
      model.updateMatrixWorld(true)
      const reserved = new THREE.Box3().setFromObject(model).expandByScalar(2)
      this.accessBounds.push(reserved)
      group.add(model)
    }
    for (const facility of this.circuit.track?.facilities ?? []) {
      const sample = this.circuit.sampleAt(facility.s)
      const side = Math.sign(facility.lateral) || 1
      const origin = sample.position
        .clone()
        .addScaledVector(sample.right, facility.lateral)
      const rotation = levelFacing(sample.right, side)
      if (facility.yaw !== undefined)
        rotation.multiply(
          new THREE.Quaternion().setFromAxisAngle(
            UP,
            THREE.MathUtils.degToRad(facility.yaw),
          ),
        )
      let model: THREE.Object3D
      let footprint = SERVICE_BUILDING_FOOTPRINTS.warehouse
      if (facility.kind === 'hotel') {
        const hotelSeed = this.seedFor('hotel')
        model = hotel.create({
          kind: hotelSeed % hotelKindCount,
          palette: (hotelSeed >>> 16) % hotelPaletteCount,
          detail: this.detail,
        }).root
        model.name = facility.name ?? 'Hotel'
        footprint = hotelFootprint
      } else if (facility.kind === 'team-garage') {
        const bayCount = facility.bays ?? 4
        model = teamGarage.create({ bayCount, detail: this.detail }).root
        model.name = facility.name ?? 'TeamGarage'
        footprint = teamGarageFootprint(bayCount)
      } else if (facility.kind === 'warehouse') {
        model = logisticsWarehouse.create({ detail: this.detail }).root
        model.name = facility.name ?? 'LogisticsWarehouse'
        footprint = SERVICE_BUILDING_FOOTPRINTS.warehouse
      } else if (facility.kind === 'reception') {
        model = teamReception.create({ detail: this.detail }).root
        model.name = facility.name ?? 'TeamReception'
        footprint = SERVICE_BUILDING_FOOTPRINTS.reception
      } else {
        const width = facility.width ?? 48
        const depth = facility.depth ?? 26
        model = parkingLot.create({
          width,
          depth,
          detail: this.detail === 'low' ? 'low' : 'high',
        }).root
        model.name = facility.name ?? 'SpectatorParking'
        footprint = { width, depth }
      }
      const site = surveyPlot(this, origin, rotation, footprint, 2, 3.5)
      let top = site?.top ?? -Infinity
      let bottom = site?.bottom ?? Infinity
      if (!site) {
        const cols = Math.max(4, Math.ceil(footprint.width / 4))
        const rows = Math.max(4, Math.ceil(footprint.depth / 4))
        const probe = new THREE.Vector3()
        for (let j = 0; j <= rows; j++) {
          for (let i = 0; i <= cols; i++) {
            probe
              .set(
                footprint.width * (i / cols - 0.5),
                0,
                footprint.depth * (j / rows - 0.5),
              )
              .applyQuaternion(rotation)
              .add(origin)
            const y = this.terrainHeightAt(probe.x, probe.z)
            top = Math.max(top, y)
            bottom = Math.min(bottom, y)
          }
        }
        top += 0.12
        bottom -= 0.3
      }
      origin.y = top
      foundations.add(origin, rotation, footprint, bottom)
      model.position.copy(origin)
      model.quaternion.copy(rotation)
      model.updateMatrixWorld(true)
      const reserved = new THREE.Box3().setFromObject(model).expandByScalar(2)
      this.accessBounds.push(reserved)
      group.add(model)
    }
    foundations.attach(group)
    return group
  },
  _buildTracksideFurniture(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'TracksideFurniture'
    if (this.circuit.track?.street) return group
    const rng = this.rngFor('furniture')

    const cabin = assets.geometry('env/cabin/high', marshalCabinGeometry)

    const marquee = assets.geometry('env/marquee/high', marqueeGeometry)

    const { geometry: stack, material: stackMat } = tyreStackPart(
      this.detail === 'low' ? 'plain' : 'detailed',
    )

    const sets: Record<'cabin' | 'marquee' | 'stack', THREE.Matrix4[]> = {
      cabin: [],
      marquee: [],
      stack: [],
    }
    const SITES = Math.max(16, Math.floor(c.length / 220))
    cabin.computeBoundingBox()
    marquee.computeBoundingBox()
    stack.computeBoundingBox()
    const footprints = {
      cabin: cabin.boundingBox!,
      marquee: marquee.boundingBox!,
      stack: stack.boundingBox!,
    }
    const foundations = new Foundations()
    const position = new THREE.Vector3()
    const margins = { cabin: 4.5, marquee: 7, stack: 1.5 }
    for (let k = 0; k < SITES; k++) {
      const s = c.wrapS((k + 0.42) * (c.length / SITES) + (rng() - 0.5) * 20)
      const i = c.sampleIndex(s)
      const side = rng() < 0.5 ? -1 : 1
      if (this.corr.skip[this._ci(i, side)]) continue
      const sm = c.samples[i]
      const yaw = Math.atan2(sm.tangent.z * side, -sm.tangent.x * side)
      const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw)
      const basis = new THREE.Matrix4().makeRotationFromQuaternion(q)
      const b = this.corr.barrier[this._ci(i, side)]
      const roll = rng()

      const put = (
        kind: keyof typeof sets,
        dx: number,
        out: number,
        extraYaw: number,
        sc = 1,
      ): void => {
        const local = _v3.set(dx, 0, -out).applyMatrix4(basis)
        position
          .copy(sm.position)
          .addScaledVector(sm.right, side * b)
          .add(local)
        if (!this.isSiteClear(position.x, position.z, margins[kind] * sc))
          return
        _q.copy(q).multiply(_qb.setFromAxisAngle(UP, extraYaw))
        const { min, max } = footprints[kind]
        const pad = {
          width: (max.x - min.x) * sc + 0.24,
          depth: (max.z - min.z) * sc + 0.24,
          x: ((min.x + max.x) * sc) / 2,
          z: ((min.z + max.z) * sc) / 2,
        }
        if (kind === 'stack') {
          // Keep the pile upright and skip terrain that slopes across its base.
          const site = surveyPlot(this, position, _q, pad, margins.stack, 0.035)
          if (!site) return
          position.y = site.surface - 0.02
        } else if (!foundations.place(this, position, _q, pad, 4)) {
          return
        }
        position.y -= min.y * sc
        _m.compose(position, _q, _v2.set(sc, sc, sc))
        sets[kind].push(_m.clone())
      }

      if (roll < 0.34) {
        put(
          'cabin',
          (rng() - 0.5) * 4,
          11.5 + rng() * 1.5,
          (rng() - 0.5) * 0.05,
        )
        put('stack', -6.5, 8.8, rng())
      } else if (roll < 0.62) {
        put('marquee', (rng() - 0.5) * 6, 14.0, (rng() - 0.5) * 0.06)
        put('cabin', 11.5, 12.0, (rng() - 0.5) * 0.1)
      } else if (roll < 0.85) {
        put('stack', 7.5, 6.6, rng())
        put('cabin', -9.0, 10.5, (rng() - 0.5) * 0.1)
      } else {
        for (let r = 0; r < 3; r++)
          put('stack', (r - 1) * 2.9, 6.4 + rng() * 1.2, rng())
      }
    }

    foundations.attach(group)

    for (const [name, geo, material] of [
      ['cabin', cabin, assets.material('env/cabinMat', marshalCabinMaterial)],
      ['marquee', marquee, assets.material('env/marqueeMat', marqueeMaterial)],
      ['stack', stack, stackMat],
    ] as const) {
      const list = sets[name]
      if (!list.length) continue
      const inst = instancedMesh(geo, material, list, {
        name: `Furniture-${name}`,
        castShadow: true,
        receiveShadow: true,
      })
      group.add(inst)
    }
    return group
  },
}
