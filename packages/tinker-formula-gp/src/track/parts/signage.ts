/**
 * Track signage, marshal posts, the timing towers and trackside furniture.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { concrete } from 'tinker-share/textures/road/concrete'
import { brushedMetal } from 'tinker-share/textures/materials/brushedMetal'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import { mapsToMaterial, setRepeat, cloneMaps } from 'tinker-share/textures/share/surface'

import { type FlagPlacement, type SignFace, UP, _m, _one, _q, _qb, _v, _v2, _v3 } from '../environmentCommon'

import { Kit } from '../environmentKit'
import { signTexture } from '../environmentTextures'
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
      const postGeo = assets.geometry('env/signpost', () =>
        new Kit(0.6)
          .box(0.1, 2.5, 0.1, { x: -0.55, y: 1.25, colour: 0x8d9298 })
          .box(0.1, 2.5, 0.1, { x: 0.55, y: 1.25, colour: 0x8d9298 })
          .box(0.3, 0.14, 0.3, { x: -0.55, y: 0.07, colour: 0x7d8288 })
          .box(0.3, 0.14, 0.3, { x: 0.55, y: 0.07, colour: 0x7d8288 })
          .build(),
      )
      const postMat = assets.material(
        'env/signpost',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0x5f656b,
            vertexColors: true,
            roughness: 0.62,
            metalness: 0.7,
            envMapIntensity: 0.5,
          }),
      )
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

    const postGeo = assets.geometry('env/marshal', () => {
      const k = new Kit(0.5)
      const W = 3.4,
        D = 2.6,
        H = 2.42
      k.box(W, H, 0.22, { y: H / 2, z: -D + 0.11, colour: 0xdfe2e5 }) // back
      for (const sx of [-1, 1])
        k.box(0.22, H, D, {
          x: sx * (W / 2 - 0.11),
          y: H / 2,
          z: -D / 2,
          colour: 0xd8dbde,
        })
      k.box(W, 1.02, 0.22, { y: 0.51, z: -0.11, colour: 0xe4e7ea })
      k.box(W, 0.5, 0.22, { y: H - 0.25, z: -0.11, colour: 0xe4e7ea })
      k.box(0.66, 0.9, 0.22, {
        x: -W / 2 + 0.33,
        y: 1.47,
        z: -0.11,
        colour: 0xe0e3e6,
      })
      k.box(1.94, 0.9, 0.06, { x: 0.38, y: 1.47, z: -0.2, colour: 0x2c3238 })
      k.box(1.98, 0.06, 0.1, { x: 0.38, y: 1.02, z: -0.16, colour: 0xb4b9be })
      k.box(1.98, 0.06, 0.1, { x: 0.38, y: 1.92, z: -0.16, colour: 0xb4b9be })
      k.box(0.06, 0.9, 0.1, { x: 1.36, y: 1.47, z: -0.16, colour: 0xb4b9be })
      k.box(0.76, 1.94, 0.07, {
        x: -W / 2 + 0.55,
        y: 0.97,
        z: -0.02,
        colour: 0x4e565e,
      })
      k.box(0.1, 0.05, 0.05, {
        x: -W / 2 + 0.22,
        y: 1.0,
        z: 0.04,
        colour: 0xc0c5ca,
      })
      for (const sx of [-1, 1]) {
        k.box(W / 2 + 0.1, 0.1, D + 0.6, {
          x: sx * (W / 4 + 0.05),
          y: H + 0.3,
          z: -D / 2 + 0.05,
          rz: sx * 0.2,
          colour: sx > 0 ? 0xc8ccd1 : 0xb3b8bd,
        })
        for (let r = 0; r < 6; r++) {
          k.box(0.075, 0.075, D + 0.6, {
            x: sx * (0.16 + r * 0.28),
            y: H + 0.33 - Math.abs(0.16 + r * 0.28) * 0.2,
            z: -D / 2 + 0.05,
            colour: sx > 0 ? 0xd2d6da : 0xa9aeb3,
          })
        }
      }
      k.box(0.2, 0.16, D + 0.66, {
        y: H + 0.4,
        z: -D / 2 + 0.05,
        colour: 0xdadee2,
      })
      k.box(W + 0.24, 0.16, 0.14, { y: H + 0.2, z: 0.28, colour: 0x9ba1a7 }) // fascia/gutter
      k.box(0.09, H, 0.09, {
        x: -W / 2 - 0.02,
        y: H / 2,
        z: 0.2,
        colour: 0x9ba1a7,
      }) // downpipe
      k.box(0.62, 0.34, 0.05, {
        x: W / 2 - 0.45,
        y: 2.16,
        z: 0.02,
        colour: 0xf2c400,
      })
      for (const sx of [0, 1])
        k.cyl(0.09, 0.44, 7, {
          x: W / 2 - 0.3 - sx * 0.24,
          y: 0.22,
          z: 0.34,
          colour: 0xa8291f,
        })
      k.box(3.3, 0.1, 0.1, { y: 1.05, z: 0.62, colour: 0xd0d4d8 })
      k.box(3.3, 0.08, 0.08, { y: 0.6, z: 0.62, colour: 0xc6cacf })
      for (const sx of [-1, 1])
        k.box(0.11, 1.1, 0.11, {
          x: sx * 1.6,
          y: 0.55,
          z: 0.62,
          colour: 0xd0d4d8,
        })
      k.cyl(0.055, 3.9, 7, { x: 1.82, y: 1.95, z: 0.3, colour: 0xa9aeb3 })
      k.box(0.1, 0.1, 0.1, { x: 1.82, y: 3.9, z: 0.3, colour: 0x8d9298 })
      return k.build()
    })
    const mat = assets.material(
      'env/marshalMat',
      () =>
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(
            assets.get('env/concreteMaps', () =>
              setRepeat(cloneMaps(concrete.create({ stain: 0.55 })), 1, 1),
            ),
          ),
          vertexColors: true,
          color: 0xffffff,
          roughness: 0.85,
          metalness: 0,
          envMapIntensity: 0.85,
        }),
    )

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
     * inherited vertex colour 0xffffff on a metalness-0.8 material, so an 11 m
     * tower of 160 mm tube read as a bright solid slab from 200 m. A real one is
     * galvanised tube (mid grey, about 0.42 albedo), the deck is dark ply, the
     * guard rail is open, and the whole thing carries a black shade canopy.
     */
    const tvGeo = assets.geometry('env/tvtower', () => {
      const k = new Kit(0.5)
      const H = 11
      const TUBE = 0x7c8288,
        DECK = 0x2e3237,
        RAIL = 0x6d7379
      for (const [dx, dz] of [
        [-0.9, -0.9],
        [0.9, -0.9],
        [-0.9, 0.9],
        [0.9, 0.9],
      ]) {
        k.box(0.16, H, 0.16, { x: dx, y: H / 2, z: dz, colour: TUBE })
        k.box(0.52, 0.22, 0.52, { x: dx, y: 0.11, z: dz, colour: 0x8d8d87 })
      }
      for (let i = 1; i * 1.5 < H; i++) {
        const y = i * 1.5
        k.box(1.95, 0.09, 0.09, { y, z: -0.9, colour: TUBE })
        k.box(1.95, 0.09, 0.09, { y, z: 0.9, colour: TUBE })
        k.box(0.09, 0.09, 1.95, { y, x: -0.9, colour: TUBE })
        k.box(0.09, 0.09, 1.95, { y, x: 0.9, colour: TUBE })
        const sgn = i % 2 ? 1 : -1
        k.box(0.075, 2.3, 0.075, {
          y: y + 0.75,
          z: -0.9,
          rz: 0.62 * sgn,
          colour: TUBE,
        })
        k.box(0.075, 2.3, 0.075, {
          y: y + 0.75,
          z: 0.9,
          rz: -0.62 * sgn,
          colour: TUBE,
        })
        k.box(0.075, 2.3, 0.075, {
          y: y + 0.75,
          x: -0.9,
          rx: 0.62 * sgn,
          colour: TUBE,
        })
        k.box(0.075, 2.3, 0.075, {
          y: y + 0.75,
          x: 0.9,
          rx: -0.62 * sgn,
          colour: TUBE,
        })
      }
      k.box(2.9, 0.1, 2.9, { y: H, colour: DECK })
      k.box(2.9, 0.22, 0.06, { y: H + 0.14, z: 1.42, colour: 0x3d4147 })
      k.box(2.9, 0.22, 0.06, { y: H + 0.14, z: -1.42, colour: 0x3d4147 })
      for (const zz of [-1.42, 1.42]) {
        k.box(2.9, 0.07, 0.07, { y: H + 1.05, z: zz, colour: RAIL })
        k.box(2.9, 0.07, 0.07, { y: H + 0.55, z: zz, colour: RAIL })
      }
      for (const xx of [-1.42, 1.42]) {
        k.box(0.07, 0.07, 2.9, { y: H + 1.05, x: xx, colour: RAIL })
        k.box(0.07, 0.07, 2.9, { y: H + 0.55, x: xx, colour: RAIL })
      }
      for (const [dx, dz] of [
        [-1.42, -1.42],
        [1.42, -1.42],
        [-1.42, 1.42],
        [1.42, 1.42],
      ]) {
        k.box(0.08, 1.12, 0.08, { x: dx, y: H + 0.56, z: dz, colour: RAIL })
      }
      for (const [dx, dz] of [
        [-1.2, -1.2],
        [1.2, -1.2],
        [-1.2, 1.2],
        [1.2, 1.2],
      ]) {
        k.box(0.07, 1.25, 0.07, { x: dx, y: H + 1.7, z: dz, colour: 0x33373c })
      }
      k.box(3.05, 0.07, 3.05, { y: H + 2.36, colour: 0x1d1f22 })
      k.box(0.52, 0.4, 1.0, { y: H + 1.3, z: -0.55, colour: 0x22252a })
      k.box(0.6, 0.1, 0.66, { y: H + 1.53, z: -0.62, colour: 0x191b1e })
      k.cyl(0.135, 0.62, 12, {
        y: H + 1.28,
        z: -1.28,
        rx: Math.PI / 2,
        colour: 0x101215,
      })
      k.cyl(0.155, 0.06, 12, {
        y: H + 1.28,
        z: -1.6,
        rx: Math.PI / 2,
        colour: 0x2b3d4a,
      })
      k.box(0.11, 1.12, 0.11, { y: H + 0.56, z: -0.55, colour: 0x3a3e43 })
      k.box(0.34, 0.06, 0.34, { y: H + 0.62, z: 0.55, colour: 0x2a2d31 })
      k.box(0.05, 0.55, 0.05, { y: H + 0.33, z: 0.55, colour: 0x2a2d31 })
      return k.build()
    })
    const metalMat = assets.material(
      'env/towerMat',
      () =>
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(
            assets.get('env/railMaps', () =>
              setRepeat(cloneMaps(brushedMetal.create({ roughBase: 0.45 })), 1, 1),
            ),
          ),
          vertexColors: true,
          color: 0xc8ccd0,
          roughness: 0.82,
          metalness: 0.8,
          envMapIntensity: 1.15,
        }),
    )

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

    const pylonGeo = assets.geometry('env/pylon', () => {
      const k = new Kit(0.4)
      const H = 36
      for (const [dx, dz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        k.box(0.28, H, 0.28, { x: dx * 0.95, y: H / 2, z: dz * 0.95 })
      }
      for (let i = 1; i * 3 < H; i++) {
        const y = i * 3
        k.box(2.1, 0.13, 0.13, { y, z: -0.95 })
        k.box(2.1, 0.13, 0.13, { y, z: 0.95 })
        k.box(0.13, 0.13, 2.1, { y, x: -0.95 })
        k.box(0.12, 3.5, 0.12, {
          y: y + 1.5,
          z: -0.95,
          rz: 0.5 * (i % 2 ? 1 : -1),
        })
        k.box(0.12, 3.5, 0.12, {
          y: y + 1.5,
          z: 0.95,
          rz: 0.5 * (i % 2 ? -1 : 1),
        })
      }
      k.box(8.0, 0.5, 1.5, { y: H + 0.5, colour: 0x9aa0a6 })
      for (let i = -3; i <= 3; i++) {
        k.box(0.95, 0.95, 0.36, {
          x: i * 1.05,
          y: H + 1.4,
          z: 0.45,
          rx: 0.45,
          colour: 0xf8f9f4,
        })
      }
      return k.build()
    })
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

    const cabin = assets.geometry('env/cabin', () => {
      const k = new Kit(0.35)
      const W = 6.0,
        D = 2.9,
        H = 2.55
      k.box(W, H, D, { y: 1.28, colour: 0xdfe2e0 })
      for (let i = 0; i < 11; i++) {
        const x = -W / 2 + 0.3 + i * 0.54
        k.box(0.07, H - 0.14, 0.06, {
          x,
          y: 1.28,
          z: D / 2 + 0.02,
          colour: 0xc2c6c4,
        })
        k.box(0.07, H - 0.14, 0.06, {
          x,
          y: 1.28,
          z: -D / 2 - 0.02,
          colour: 0xb6bab8,
        })
      }
      for (const sx of [-1, 1]) {
        k.box(W / 2 + 0.14, 0.1, D + 0.34, {
          x: sx * (W / 4 + 0.06),
          y: 2.66,
          rz: sx * 0.16,
          colour: sx > 0 ? 0xc6cac8 : 0xb0b4b2,
        })
        for (let r = 0; r < 5; r++) {
          k.box(0.08, 0.08, D + 0.34, {
            x: sx * (0.28 + r * 0.55),
            y: 2.7 - (0.28 + r * 0.55) * 0.16,
            colour: sx > 0 ? 0xd2d6d4 : 0xa6aaa8,
          })
        }
      }
      k.box(0.22, 0.16, D + 0.4, { y: 2.76, colour: 0xdadedc })
      k.box(W + 0.26, 0.14, 0.12, {
        y: 2.52,
        z: D / 2 + 0.16,
        colour: 0x9ba19b,
      }) // fascia
      k.box(0.08, H, 0.08, {
        x: -W / 2 - 0.02,
        y: 1.28,
        z: D / 2 + 0.1,
        colour: 0x9ba19b,
      }) // downpipe
      k.box(1.02, 2.05, 0.07, {
        x: -2.0,
        y: 1.03,
        z: D / 2 + 0.02,
        colour: 0xa8b0aa,
      })
      k.box(0.86, 1.92, 0.06, {
        x: -2.0,
        y: 1.0,
        z: D / 2 + 0.06,
        colour: 0x515b62,
      })
      k.box(0.1, 0.05, 0.05, {
        x: -1.66,
        y: 1.02,
        z: D / 2 + 0.12,
        colour: 0xc8ccca,
      })
      k.box(1.2, 0.1, 0.42, {
        x: -2.0,
        y: 0.2,
        z: D / 2 + 0.28,
        colour: 0x8f9391,
      })
      k.box(1.2, 0.1, 0.42, {
        x: -2.0,
        y: 0.36,
        z: D / 2 + 0.14,
        colour: 0x9a9e9c,
      })
      k.box(2.68, 1.02, 0.06, {
        x: 1.2,
        y: 1.65,
        z: D / 2 - 0.03,
        colour: 0x39454c,
      })
      k.box(2.74, 0.07, 0.11, {
        x: 1.2,
        y: 1.16,
        z: D / 2 + 0.04,
        colour: 0xb0b6b2,
      })
      k.box(2.74, 0.07, 0.11, {
        x: 1.2,
        y: 2.14,
        z: D / 2 + 0.04,
        colour: 0xb0b6b2,
      })
      k.box(0.07, 1.02, 0.11, {
        x: -0.16,
        y: 1.65,
        z: D / 2 + 0.04,
        colour: 0xb0b6b2,
      })
      k.box(0.07, 1.02, 0.11, {
        x: 2.56,
        y: 1.65,
        z: D / 2 + 0.04,
        colour: 0xb0b6b2,
      })
      k.box(0.05, 1.02, 0.09, {
        x: 1.2,
        y: 1.65,
        z: D / 2 + 0.03,
        colour: 0xa8aeaa,
      })
      k.box(1.55, 0.36, 0.05, {
        x: -1.9,
        y: 2.28,
        z: D / 2 + 0.06,
        colour: 0xe8a41c,
      })
      k.box(0.42, 0.52, 0.2, {
        x: 2.62,
        y: 0.9,
        z: D / 2 + 0.1,
        colour: 0x6f7472,
      })
      k.box(W, 0.16, D, { y: 0.1, colour: 0x8f9391 })
      k.box(0.3, 0.32, 0.3, { x: -2.4, y: 0.16, z: 1.2, colour: 0x6f7472 })
      k.box(0.3, 0.32, 0.3, { x: 2.4, y: 0.16, z: 1.2, colour: 0x6f7472 })
      k.box(0.3, 0.32, 0.3, { x: -2.4, y: 0.16, z: -1.2, colour: 0x6f7472 })
      k.box(0.3, 0.32, 0.3, { x: 2.4, y: 0.16, z: -1.2, colour: 0x6f7472 })
      return k.build()
    })

    const marquee = assets.geometry('env/marquee', () => {
      const k = new Kit(0.3)
      const W = 12,
        D = 8,
        H = 2.6,
        RIDGE = 1.7
      const pitch = Math.atan2(RIDGE, D / 2)
      const slope = Math.hypot(RIDGE, D / 2)
      k.box(W, 0.1, slope, {
        y: H + RIDGE / 2,
        z: -D / 4,
        rx: pitch,
        colour: 0xf2f0ea,
      })
      k.box(W, 0.1, slope, {
        y: H + RIDGE / 2,
        z: D / 4,
        rx: -pitch,
        colour: 0xf2f0ea,
      })
      for (const sx of [-1, 1]) {
        k.box(0.12, H, 0.12, {
          x: sx * (W / 2 - 0.2),
          y: H / 2,
          z: -D / 2 + 0.2,
          colour: 0xc8ccca,
        })
        k.box(0.12, H, 0.12, {
          x: sx * (W / 2 - 0.2),
          y: H / 2,
          z: D / 2 - 0.2,
          colour: 0xc8ccca,
        })
        k.box(0.12, H, 0.12, {
          x: sx * (W / 2 - 0.2),
          y: H / 2,
          z: 0,
          colour: 0xc8ccca,
        })
      }
      k.box(W, H * 0.9, 0.08, {
        y: H * 0.45,
        z: -D / 2 + 0.2,
        colour: 0xeceae4,
      })
      k.box(0.2, RIDGE, D, { y: H + RIDGE / 2, colour: 0xe6e4de })
      return k.build()
    })

    const truck = assets.geometry('env/recovery', () =>
      new Kit(0.4)
        .box(2.5, 1.5, 5.6, { y: 1.35, z: 0.6, colour: 0xd8d2c4 }) // flatbed body
        .box(2.4, 1.6, 2.2, { y: 1.5, z: -3.2, colour: 0xd05a2a }) // cab
        .box(2.2, 0.7, 2.0, { y: 2.5, z: -3.1, colour: 0x37424c }) // cab glass
        .box(0.35, 0.45, 5.4, { x: -1.28, y: 0.62, z: 0.6, colour: 0x26292c })
        .box(0.35, 0.45, 5.4, { x: 1.28, y: 0.62, z: 0.6, colour: 0x26292c })
        .box(0.5, 0.5, 3.6, { y: 2.6, z: 1.2, ry: 0.0, colour: 0xb8b2a4 }) // crane boom
        .box(2.5, 0.22, 0.5, { y: 2.28, z: -2.0, colour: 0xf0c400 })
        .build(),
    )

    const stack = assets.geometry('env/sparetyres', () => {
      const k = new Kit(1.2)
      for (let r = 0; r < 3; r++) {
        for (let i = 0; i < 4; i++) {
          k.cyl(0.35, 0.24, 10, {
            x: (r - 1) * 0.78,
            y: 0.13 + i * 0.25,
            colour: i % 2 ? 0x2b2b2d : 0x232326,
          })
        }
      }
      return k.build()
    })

    const mat = assets.material(
      'env/furniture',
      () =>
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(
            assets.get('env/concreteMaps', () =>
              setRepeat(cloneMaps(concrete.create({ stain: 0.55 })), 1, 1),
            ),
          ),
          vertexColors: true,
          color: 0xffffff,
          roughness: 0.82,
          metalness: 0.02,
          envMapIntensity: 0.7,
        }),
    )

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
