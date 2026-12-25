/** Track signage, marshal posts, timing towers and trackside furniture. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  signPostGeometry,
  signPostMaterial,
} from 'tinker-share/models/environments/signage/signPost'
import {
  marshalPostGeometry,
  marshalPostMaterial,
} from 'tinker-share/models/environments/signage/marshalPost'
import { timingTowerGeometry } from 'tinker-share/models/environments/signage/timingTower'
import { pylonGeometry } from 'tinker-share/models/environments/signage/pylon'
import { marshalCabinGeometry } from 'tinker-share/models/environments/signage/marshalCabin'
import {
  marqueeGeometry,
  marqueeMaterial,
} from 'tinker-share/models/environments/signage/marquee'
import { spareTyresGeometry } from 'tinker-share/models/environments/signage/spareTyres'
import {
  furnitureMaterial,
  towerMaterial,
} from 'tinker-share/models/environments/signage/share/materials'
import { makeRng, hashSeed } from 'tinker-share/lib/textures/noise'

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
import { UP } from '../circuit/layout'

import {
  brakingDistances,
  detectionSign,
  startSign,
  distanceSign,
} from '../environment/signTextures'
import type { Environment } from '../environment'
import { sampleTerrainHeight } from './terrain'

const _barrierProbe = new THREE.Vector3()

/** True only when (x, z) sits at least `margin` metres outside the barrier of its GLOBAL nearest track segment. */
function isOutsideBarriers(
  env: Environment,
  x: number,
  z: number,
  margin: number,
): boolean {
  const c = env.circuit
  const near = c.nearest(_barrierProbe.set(x, 0, z))
  const side = Math.sign(near.lateral) || 1
  const barrier = env._outerBarrierWidth(c.sampleIndex(near.s), side)
  return Math.abs(near.lateral) >= barrier + margin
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
      const q = this._faceTrack(sm, side, new THREE.Quaternion())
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
      geo.translate(0, g.wide ? 2.3 : 2.0, 0)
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
        { castShadow: true },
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
        { castShadow: true },
      )
      group.add(inst)
    }
    return group
  },
  _buildMarshalPosts(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'MarshalPosts'

    const postGeo = assets.geometry('env/marshal', marshalPostGeometry)
    const mat = assets.material('env/marshalMat', marshalPostMaterial)

    const count = Math.max(14, Math.floor(c.length / 165))
    const mats: THREE.Matrix4[] = [],
      flags: FlagPlacement[] = []
    const rngM = makeRng(hashSeed('marshal-crew'))
    for (let i = 0; i < count; i++) {
      const s = c.wrapS((i + 0.35) * (c.length / count))
      const idx = c.sampleIndex(s)
      const sm = c.samples[idx]
      const side = i % 2 ? 1 : -1
      if (this.corr.skip[this._ci(idx, side)]) continue
      const lat = side * (this.corr.barrier[this._ci(idx, side)] + 3.4)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      if (
        !isOutsideBarriers(this, _v.x, _v.z, 2.0) ||
        this._inStructure(_v.x, _v.z, 3)
      )
        continue
      _v.y = this.terrainHeightAt(_v.x, _v.z)
      const q = this._faceTrack(sm, side, new THREE.Quaternion())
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
        if (
          !isOutsideBarriers(this, off.x, off.z, 0.8) ||
          this._inStructure(off.x, off.z, 0.8)
        )
          continue
        off.y = this.terrainHeightAt(off.x, off.z)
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
    group.add(inst)
    if (flags.length)
      group.add(this._flagField(flags, 1.15, 0.75, 1.85, 3.72, 2, 0.3))
    return group
  },
  _buildTowers(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'Towers'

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
      const lat = side * (this.corr.barrier[this._ci(idx, side)] + 5.5)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      if (
        !isOutsideBarriers(this, _v.x, _v.z, 2.5) ||
        this._inStructure(_v.x, _v.z, 2.5)
      )
        return
      _v.y = this.terrainHeightAt(_v.x, _v.z)
      _m.compose(_v, this._faceTrack(sm, side, _q), _one)
      tvM.push(_m.clone())
    })
    if (tvM.length) {
      const tv = instancedMesh(tvGeo, metalMat, tvM, { castShadow: true })
      group.add(tv)
    }

    const pylonGeo = assets.geometry('env/pylon', pylonGeometry)
    const pylonSpots = [0.05, 0.17, 0.28, 0.39, 0.5, 0.62, 0.74, 0.86, 0.95]
    const pylons = new THREE.InstancedMesh(
      pylonGeo,
      metalMat,
      pylonSpots.length,
    )
    pylons.castShadow = true
    let pylonCount = 0
    pylonSpots.forEach((f, i) => {
      const idx = c.sampleIndex(f * c.length)
      const sm = c.samples[idx]
      const side = i % 3 === 0 ? -1 : 1
      const lat = side * (this.corr.barrier[this._ci(idx, side)] + 24)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      if (
        !isOutsideBarriers(this, _v.x, _v.z, 4.5) ||
        this._inStructure(_v.x, _v.z, 4.5)
      )
        return
      _v.y = this.terrainHeightAt(_v.x, _v.z)
      _m.compose(_v, this._faceTrack(sm, side, _q), _one)
      pylons.setMatrixAt(pylonCount++, _m)
    })
    pylons.count = pylonCount
    pylons.instanceMatrix.needsUpdate = true
    group.add(pylons)
    return group
  },
  _buildTracksideFurniture(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'TracksideFurniture'
    const rng = makeRng(hashSeed('furniture'))

    const cabin = assets.geometry('env/cabin', marshalCabinGeometry)

    const marquee = assets.geometry('env/marquee', marqueeGeometry)

    const stack = assets.geometry('env/sparetyres', spareTyresGeometry)

    const mat = assets.material('env/furniture', furnitureMaterial)

    const sets: Record<'cabin' | 'marquee' | 'stack', THREE.Matrix4[]> = {
      cabin: [],
      marquee: [],
      stack: [],
    }
    const SITES = 72
    cabin.computeBoundingBox()
    marquee.computeBoundingBox()
    const footprints = {
      cabin: cabin.boundingBox!,
      marquee: marquee.boundingBox!,
    }
    const foundations: THREE.Matrix4[] = []
    const position = new THREE.Vector3()
    const corner = new THREE.Vector3()
    const ground = { height: 0, grass: 0, gravel: 0 }
    const foundation = (
      kind: keyof typeof footprints,
      sc: number,
      s: number,
    ): boolean => {
      const box = footprints[kind]
      const minX = box.min.x * sc - 0.12
      const maxX = box.max.x * sc + 0.12
      const minZ = box.min.z * sc - 0.12
      const maxZ = box.max.z * sc + 0.12
      let top = -Infinity
      let bottom = Infinity
      for (let j = 0; j <= 4; j++) {
        for (let i = 0; i <= 4; i++) {
          corner
            .set(
              minX + ((maxX - minX) * i) / 4,
              0,
              minZ + ((maxZ - minZ) * j) / 4,
            )
            .applyQuaternion(_q)
            .add(position)
          if (!isOutsideBarriers(this, corner.x, corner.z, 1.5)) return false
          const near = c.nearest(corner, s)
          this.sampleDrivingGround(near.s, near.lateral, ground)
          const meshY = this.terrain
            ? sampleTerrainHeight(this.terrain, corner.x, corner.z)
            : ground.height
          const surface = Math.max(ground.height, meshY)
          top = Math.max(top, surface)
          bottom = Math.min(bottom, surface)
        }
      }
      // Skip sloped sites rather than embedding cabins or marquees into a hillside.
      const span = Math.max(maxX - minX, maxZ - minZ)
      if (top - bottom > Math.max(0.5, span * 0.12)) return false
      // The building stands on a horizontal plinth whose sides extend into the slope.
      top += 0.04
      bottom -= 0.3
      corner
        .set((minX + maxX) / 2, 0, (minZ + maxZ) / 2)
        .applyQuaternion(_q)
        .add(position)
      corner.y = (top + bottom) / 2
      _m.compose(corner, _q, _v2.set(maxX - minX, top - bottom, maxZ - minZ))
      foundations.push(_m.clone())
      position.y = top - box.min.y * sc
      return true
    }
    const margins = { cabin: 4.5, marquee: 7, stack: 1.5 }
    for (let k = 0; k < SITES; k++) {
      const s = c.wrapS((k + 0.42) * (c.length / SITES) + (rng() - 0.5) * 60)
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
        if (
          !isOutsideBarriers(this, position.x, position.z, margins[kind] * sc) ||
          this._inStructure(position.x, position.z, margins[kind] * sc)
        )
          return
        _q.copy(q).multiply(_qb.setFromAxisAngle(UP, extraYaw))
        if (kind === 'stack') {
          position.y = this._vergeY(i, side, side * (b + out)) + 0.02
        } else if (!foundation(kind, sc, s)) {
          return
        }
        _m.compose(position, _q, _v2.set(sc, sc, sc))
        sets[kind].push(_m.clone())
      }

      if (roll < 0.34) {
        const rows = 2 + Math.floor(rng() * 2)
        for (let r = 0; r < rows; r++)
          put(
            'cabin',
            (r - (rows - 1) / 2) * 6.6,
            11.5 + rng() * 1.5,
            (rng() - 0.5) * 0.05,
          )
        put('stack', -10.5, 9.2, rng())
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

    if (foundations.length) {
      const geo = assets.geometry(
        'env/furnitureFoundation',
        () => new THREE.BoxGeometry(1, 1, 1),
      )
      const material = assets.material(
        'env/furnitureFoundation',
        () =>
          new THREE.MeshStandardMaterial({ color: 0x91938c, roughness: 0.94 }),
      )
      group.add(
        instancedMesh(geo, material, foundations, {
          name: 'FurnitureFoundations',
          castShadow: true,
          receiveShadow: true,
        }),
      )
    }

    for (const [name, geo, material = mat] of [
      ['cabin', cabin],
      ['marquee', marquee, assets.material('env/marqueeMat', marqueeMaterial)],
      ['stack', stack],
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
