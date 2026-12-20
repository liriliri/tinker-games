/**
 * Track signage, marshal posts, the timing towers and trackside furniture.
 */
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
import { marqueeGeometry } from 'tinker-share/models/environments/signage/marquee'
import { recoveryTruckGeometry } from 'tinker-share/models/environments/signage/recoveryTruck'
import { spareTyresGeometry } from 'tinker-share/models/environments/signage/spareTyres'
import {
  furnitureMaterial,
  towerMaterial,
} from 'tinker-share/models/environments/signage/share/materials'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'

import {
  type FlagPlacement,
  type SignFace,
  _m,
  _one,
  _q,
  _qb,
  _v,
  _v2,
  _v3,
} from '../environment/common'
import { UP } from '../circuit/layout'

import { signTexture } from '../environment/textures'
import type { Environment } from '../environment'
export const signagePart = {
  _buildSignage(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'Signage'
    const n = c.samples.length

    const drsDetect = signTexture(
      'env/signDrsDetect',
      (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.fillStyle = '#0b1626'
        ctx.fillRect(0, 0, w, h)
        ctx.strokeStyle = '#5f7fb0'
        ctx.lineWidth = 8
        ctx.strokeRect(6, 6, w - 12, h - 12)
        ctx.fillStyle = '#ffffff'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.font = '900 118px Helvetica, Arial, sans-serif'
        ctx.fillText('DRS', w / 2, h * 0.38)
        ctx.font = '700 50px Helvetica, Arial, sans-serif'
        ctx.fillStyle = '#9fc4ff'
        ctx.fillText('DETECTION', w / 2, h * 0.76)
      },
    )
    const drsStart = signTexture(
      'env/signDrsStart',
      (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.fillStyle = '#06331c'
        ctx.fillRect(0, 0, w, h)
        ctx.strokeStyle = '#3fd07a'
        ctx.lineWidth = 8
        ctx.strokeRect(6, 6, w - 12, h - 12)
        ctx.fillStyle = '#ffffff'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.font = '900 128px Helvetica, Arial, sans-serif'
        ctx.fillText('DRS', w / 2, h * 0.4)
        ctx.font = '700 54px Helvetica, Arial, sans-serif'
        ctx.fillStyle = '#8dffbc'
        ctx.fillText('ZONE', w / 2, h * 0.77)
      },
    )
    const distBoards = [50, 100, 150, 200].map((d) =>
      signTexture(
        `env/signD${d}`,
        (ctx: CanvasRenderingContext2D, w: number, h: number) => {
          ctx.fillStyle = '#f2f2ee'
          ctx.fillRect(0, 0, w, h)
          ctx.strokeStyle = '#20242a'
          ctx.lineWidth = 10
          ctx.strokeRect(8, 8, w - 16, h - 16)
          ctx.fillStyle = '#15181c'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.font = '900 160px Helvetica, Arial, sans-serif'
          ctx.fillText(String(d), w / 2, h / 2 + 8)
        },
      ),
    )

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
      _v.y = this._vergeY(i, side, lat)
      const q = this._faceTrack(sm, side, new THREE.Quaternion())
      let g = groups.get(key)
      if (!g) groups.set(key, (g = { tex, wide, list: [] }))
      g.list.push({ p: _v.clone(), q })
      posts.push({ p: _v.clone(), q })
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
        g.wide ? 2.8 : 1.5,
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
      const inst = new THREE.InstancedMesh(geo, mat, g.list.length)
      g.list.forEach((o, i) => {
        _m.compose(o.p, o.q, _one)
        inst.setMatrixAt(i, _m)
      })
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = true
      group.add(inst)
    }

    if (posts.length) {
      const postGeo = assets.geometry('env/signpost', signPostGeometry)
      const postMat = assets.material('env/signpost', signPostMaterial)
      const inst = new THREE.InstancedMesh(postGeo, postMat, posts.length)
      posts.forEach((o, i) => {
        _m.compose(o.p, o.q, _one)
        inst.setMatrixAt(i, _m)
      })
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = true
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
      _v.y = this._vergeY(idx, side, lat)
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
        this._person(
          off,
          q,
          j === 1 ? 0xd9531e : 0xe8681f,
          [2, 0, 4, 6, 7][j === 2 ? 0 : 1 + Math.floor(rngM() * 4)],
          (rngM() - 0.5) * 1.6,
        )
      }
    }
    const inst = new THREE.InstancedMesh(postGeo, mat, mats.length)
    inst.castShadow = inst.receiveShadow = true
    mats.forEach((m, i) => inst.setMatrixAt(i, m))
    inst.instanceMatrix.needsUpdate = true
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
     * Broadcast camera scaffold. The old one was a white ladder-box: every member
     * inherited vertex colour 0xffffff, so an 11 m tower of 160 mm tube read as
     * a bright solid slab from 200 m. A real one is galvanised tube (mid grey,
     * about 0.42 albedo), the deck is dark ply, the guard rail is open, and the
     * whole thing carries a black shade canopy.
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
      _v.y = this._vergeY(idx, side, lat)
      _m.compose(_v, this._faceTrack(sm, side, _q), _one)
      tvM.push(_m.clone())
    })
    if (tvM.length) {
      const tv = new THREE.InstancedMesh(tvGeo, metalMat, tvM.length)
      tv.castShadow = true
      tvM.forEach((m, i) => tv.setMatrixAt(i, m))
      tv.instanceMatrix.needsUpdate = true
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
    pylonSpots.forEach((f, i) => {
      const idx = c.sampleIndex(f * c.length)
      const sm = c.samples[idx]
      const side = i % 3 === 0 ? -1 : 1
      const lat = side * (this.corr.barrier[this._ci(idx, side)] + 24)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      _v.y = this.terrainHeightAt(_v.x, _v.z)
      _m.compose(_v, this._faceTrack(sm, side, _q), _one)
      pylons.setMatrixAt(i, _m)
    })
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

    const truck = assets.geometry('env/recovery', recoveryTruckGeometry)

    const stack = assets.geometry('env/sparetyres', spareTyresGeometry)

    const mat = assets.material('env/furniture', furnitureMaterial)

    const sets: Record<
      'cabin' | 'marquee' | 'truck' | 'stack',
      THREE.Matrix4[]
    > = { cabin: [], marquee: [], truck: [], stack: [] }
    const SITES = 72
    for (let k = 0; k < SITES; k++) {
      const s = c.wrapS((k + 0.42) * (c.length / SITES) + (rng() - 0.5) * 60)
      const i = c.sampleIndex(s)
      const side = rng() < 0.5 ? -1 : 1
      if (this.corr.skip[this._ci(i, side)]) continue
      const sm = c.samples[i]
      const q = this._faceTrack(sm, side, new THREE.Quaternion())
      const basis = new THREE.Matrix4().makeRotationFromQuaternion(q)
      const b = this.corr.barrier[this._ci(i, side)]
      const roll = rng()

      const put = (
        list: THREE.Matrix4[],
        dx: number,
        out: number,
        extraYaw: number,
        sc = 1,
      ): void => {
        const local = _v3.set(dx, 0, -out).applyMatrix4(basis)
        _v.copy(sm.position)
          .addScaledVector(sm.right, side * b)
          .add(local)
        _v.y = this._vergeY(i, side, side * (b + out)) + 0.02
        _q.copy(q).multiply(_qb.setFromAxisAngle(UP, extraYaw))
        _m.compose(_v, _q, _v2.set(sc, sc, sc))
        list.push(_m.clone())
      }

      if (roll < 0.34) {
        const rows = 2 + Math.floor(rng() * 2)
        for (let r = 0; r < rows; r++)
          put(
            sets.cabin,
            (r - (rows - 1) / 2) * 6.6,
            11.5 + rng() * 1.5,
            (rng() - 0.5) * 0.05,
          )
        put(sets.stack, -10.5, 9.2, rng())
      } else if (roll < 0.62) {
        put(sets.marquee, (rng() - 0.5) * 6, 14.0, (rng() - 0.5) * 0.06)
        put(sets.cabin, 11.5, 12.0, (rng() - 0.5) * 0.1)
      } else if (roll < 0.85) {
        put(
          sets.truck,
          (rng() - 0.5) * 4,
          6.2,
          Math.PI * 0.5 + (rng() - 0.5) * 0.2,
        )
        put(sets.stack, 7.5, 6.6, rng())
        put(sets.cabin, -9.0, 10.5, (rng() - 0.5) * 0.1)
      } else {
        for (let r = 0; r < 3; r++)
          put(sets.stack, (r - 1) * 2.9, 6.4 + rng() * 1.2, rng())
      }
    }

    for (const [name, geo] of [
      ['cabin', cabin],
      ['marquee', marquee],
      ['truck', truck],
      ['stack', stack],
    ] as const) {
      const list = sets[name]
      if (!list.length) continue
      const inst = new THREE.InstancedMesh(geo, mat, list.length)
      inst.castShadow = inst.receiveShadow = true
      list.forEach((m, idx) => inst.setMatrixAt(idx, m))
      inst.instanceMatrix.needsUpdate = true
      inst.name = `Furniture-${name}`
      group.add(inst)
    }
    return group
  },
}
