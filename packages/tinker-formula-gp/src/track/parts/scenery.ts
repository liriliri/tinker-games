/**
 * Vegetation, the spectator estate, the far landscape and the distant buildings.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { concrete } from 'tinker-share/textures/road/concrete'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import { setRepeat, cloneMaps } from 'tinker-share/textures/share/surface'
import { mergeGeometries } from 'tinker-share/lib/three/geometry'
import { setShadows } from 'tinker-share/lib/three/shadow'

import { clamp, lerp } from 'tinker-share/lib/math'
import {
  type CityBand,
  type MassBand,
  type TreeMassOptions,
  UP,
  _col,
  _m,
  _one,
  _q,
  _qb,
  _v,
  _v2,
  _v3,
} from '../environment/common'

import {
  aerialPerspective,
  bladeCardTexture,
  crownAtlas,
  treeMassTexture,
} from '../environment/foliage'
import { Kit } from 'tinker-share/lib/three/kit'
import { TUFT_FRAG, TUFT_VERT } from '../environment/shaders'
import { canvasTexture } from '../environment/textures'
import type { Environment } from '../environment'
export const sceneryPart = {
  _buildGrassTufts(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'GrassCards'
    if (this.detail === 'low') return group
    const c = this.circuit
    const n = c.samples.length
    const rng = this.rng
    const tex = bladeCardTexture('env/blade', 0.34)
    const FADE = new THREE.Vector2(26, 52)

    const card = (() => {
      const a = new THREE.PlaneGeometry(0.58, 0.42)
      a.translate(0, 0.21, 0)
      const b = a.clone()
      b.rotateY(Math.PI / 2)
      return mergeGeometries([a, b])
    })()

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
        // the cure is to break its SILHOUETTE: a band of short blades straddling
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
          vertexShader: TUFT_VERT,
          fragmentShader: TUFT_FRAG,
          side: THREE.DoubleSide,
          fog: true,
        }),
        mats.length,
      )
      mats.forEach((m, i) => inst.setMatrixAt(i, m))
      inst.instanceMatrix.needsUpdate = true
      inst.computeBoundingSphere()
      group.add(inst)
    }
    return group
  },
  _buildTrees(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Trees'
    const c = this.circuit
    const rng = this.rng

    const trunkGeo = assets.geometry('env/trunk', () =>
      new Kit(0.7)
        .cyl(0.17, 3.9, 6, { y: 1.95, r2: 0.35 })
        .cyl(0.1, 1.9, 5, { y: 4.3, x: 0.36, rz: -0.42, r2: 0.16 })
        .cyl(0.1, 1.9, 5, { y: 4.2, x: -0.34, rz: 0.45, r2: 0.16 })
        .build(),
    )
    const trunkMat = assets.material(
      'env/trunkMat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x4a3a2c,
          vertexColors: true,
          roughness: 0.96,
          metalness: 0,
          envMapIntensity: 0.45,
        }),
    )

    const canopyGeo = (cell: number): THREE.BufferGeometry =>
      assets.geometry(`env/canopy-${cell}`, () => {
        const mk = (
          w: number,
          h: number,
          y: number,
          ry: number,
          c: number,
          flip: boolean,
        ): THREE.PlaneGeometry => {
          const p = new THREE.PlaneGeometry(w, h)
          const uv = p.attributes.uv
          const ox = (c % 2) * 0.5,
            oy = ((c >> 1) & 1) * 0.5
          for (let i = 0; i < uv.count; i++) {
            const u = flip ? 1 - uv.getX(i) : uv.getX(i)
            uv.setXY(i, ox + u * 0.5, oy + uv.getY(i) * 0.5)
          }
          uv.needsUpdate = true
          p.translate(0, y, 0)
          p.rotateY(ry)
          return p
        }
        return mergeGeometries([
          mk(7.4, 7.0, 6.0, 0, cell, false),
          mk(6.9, 6.5, 5.7, Math.PI / 2, (cell + 1) & 3, true),
          mk(5.0, 4.5, 7.4, Math.PI / 4, (cell + 2) & 3, false),
          mk(4.6, 4.2, 4.6, -Math.PI / 3, (cell + 3) & 3, true),
        ])
      })
    const canopyMat = assets.material('env/canopyMat', () => {
      const m = new THREE.MeshStandardMaterial({
        map: crownAtlas(),
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 0.92,
        metalness: 0,
        envMapIntensity: 0.8,
        color: 0xffffff,
      })
      m.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vApexCrown;',
          )
          .replace(
            '#include <begin_vertex>',
            `
            #include <begin_vertex>
            vec3 apexCrownL = normalize( vec3( position.x, ( position.y - 6.0 ) * 1.45, position.z ) + 1e-4 );
            vApexCrown = normalize( ( modelMatrix * instanceMatrix * vec4( apexCrownL, 0.0 ) ).xyz );`,
          )
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vApexCrown;',
          )
          .replace(
            '#include <normal_fragment_begin>',
            `
            #include <normal_fragment_begin>
            normal = normalize( mix( normal, normalize( vApexCrown ), 0.78 ) );`,
          )
      }
      // Same haze law as the woodland masses, so a 200 m tree and the 1 km
      // treeline behind it can never swap places in depth.
      aerialPerspective(m, { key: 'canopy' })
      m.customProgramCacheKey = () => 'apex-canopy-ball-ap'
      return m
    })

    const COUNT = this.detail === 'low' ? 500 : 2200
    const trunkM: THREE.Matrix4[] = [],
      tints: number[] = []
    let placed = 0,
      tries = 0
    while (placed < COUNT && tries < COUNT * 30) {
      tries++
      const cx = lerp(this.bounds.minX - 400, this.bounds.maxX + 400, rng())
      const cz = lerp(this.bounds.minZ - 400, this.bounds.maxZ + 400, rng())
      const cluster = 5 + Math.floor(rng() * 14)
      const spread = 12 + rng() * 48
      for (let j = 0; j < cluster && placed < COUNT; j++) {
        const x = cx + (rng() - 0.5) * spread * 2
        const z = cz + (rng() - 0.5) * spread * 2
        /**
         * TREES BELONG ON THE TREELINE, NOT IN THE NEAR-MID FIELD.
         *
         * The old test only rejected a tree that landed inside the terrain carve,
         * so a 24 m oak could stand 45 m past the barrier. Measured in `wide`: the
         * nearest canopy in frame sat at 138 m at instance scale 1.23, and the
         * four nearest were 138-204 m — roughly 200 px of crown on a 900 px
         * frame.
         *
         * 300 m was an over-correction and it emptied the mid-ground: measured on
         * `wide` against the round-5 baseline, pushing the trees out that far cost
         * SIX cells more than 15 % of their edge energy. Swept and measured, cells
         * losing >15 % edge on `wide`: 300 m -> 6, 240 m -> 4, **200 m -> 4**,
         * 170 m -> 3. 170 m recovers one more cell but walks back toward the 138 m
         * case, so 200 m is defensible in both directions.
         */
        if (this._sampleField(x, z).d < 200) continue
        if (this._inStructure(x, z)) continue
        const y = this.terrainHeightAt(x, z) - 0.3
        const kind = rng()
        // tallest tree in the wood is ~17 m, which is a mature hedgerow ash.
        const s = 0.68 + rng() * 0.66
        let sx = s,
          sy = s * (0.85 + rng() * 0.5)
        if (kind < 0.2) {
          sx = s * (0.48 + rng() * 0.12)
          sy = s * (1.55 + rng() * 0.45)
        } else if (kind < 0.34) {
          sx = s * (1.2 + rng() * 0.3)
          sy = s * (0.62 + rng() * 0.16)
        } else if (kind < 0.46) {
          sx = s * (0.66 + rng() * 0.14)
          sy = s * (1.2 + rng() * 0.3)
        }
        _q.setFromAxisAngle(UP, rng() * Math.PI * 2)
        const lb = rng() * Math.PI * 2
        _q.multiply(
          _qb.setFromAxisAngle(
            _v3.set(Math.cos(lb), 0, Math.sin(lb)),
            0.02 + rng() * 0.085,
          ),
        )
        _m.compose(_v.set(x, y, z), _q, _v2.set(sx, sy, sx))
        trunkM.push(_m.clone())
        const g = 0.74 + rng() * 0.48
        tints.push(g * (0.94 + rng() * 0.14), g, g * (0.84 + rng() * 0.22))
        placed++
      }
    }

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, placed)
    trunks.castShadow = true
    trunks.receiveShadow = true
    for (let i = 0; i < placed; i++) trunks.setMatrixAt(i, trunkM[i])
    trunks.instanceMatrix.needsUpdate = true
    group.add(trunks)

    for (let cell = 0; cell < 4; cell++) {
      const sel = []
      for (let i = cell; i < placed; i += 4) sel.push(i)
      if (!sel.length) continue
      const canopies = new THREE.InstancedMesh(
        canopyGeo(cell),
        canopyMat,
        sel.length,
      )
      const tc = new Float32Array(sel.length * 3)
      sel.forEach((src, k) => {
        canopies.setMatrixAt(k, trunkM[src])
        tc[k * 3] = tints[src * 3]
        tc[k * 3 + 1] = tints[src * 3 + 1]
        tc[k * 3 + 2] = tints[src * 3 + 2]
      })
      canopies.instanceColor = new THREE.InstancedBufferAttribute(tc, 3)
      canopies.instanceMatrix.needsUpdate = true
      canopies.instanceColor.needsUpdate = true
      canopies.castShadow = true
      canopies.name = `Canopy-${cell}`
      group.add(canopies)
    }

    const bushGeo = assets.geometry('env/bush', () => {
      const a = new THREE.PlaneGeometry(5.4, 1.7)
      a.translate(0, 0.85, 0)
      const b = new THREE.PlaneGeometry(1.5, 1.5)
      b.translate(0, 0.75, 0)
      b.rotateY(Math.PI / 2)
      return mergeGeometries([a, b])
    })
    const bushMat = assets.material(
      'env/bushMat',
      () =>
        new THREE.MeshStandardMaterial({
          map: treeMassTexture('env/scrubTex', {
            dark: [33, 41, 30],
            lit: [80, 90, 64],
            solid: 0.88,
            relief: 0.42,
            chew: 90,
            blobs: 1200,
          }),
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

    const carGeo = carParkGeometry()
    const coachGeo = coachGeometry()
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
          if (f.d < 38) continue // never inside the circuit envelope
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
    const hedgeGeo = assets.geometry('env/hedgeSeg', () => {
      const a = new THREE.PlaneGeometry(8.4, 2.5)
      a.translate(0, 1.25, 0)
      const b = new THREE.PlaneGeometry(2.3, 2.2)
      b.translate(0, 1.1, 0)
      b.rotateY(Math.PI / 2)
      return mergeGeometries([a, b])
    })
    const hedgeMat = assets.material('env/hedgeMat', () =>
      aerialPerspective(
        new THREE.MeshStandardMaterial({
          map: treeMassTexture('env/hedgeTex', {
            dark: [40, 48, 30],
            lit: [88, 98, 56],
            solid: 0.94,
            relief: 0.3,
            chew: 55,
            blobs: 1400,
            form: 0.62,
            hue: 0.16,
          }),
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
      assets.geometry(`env/mass-${key}-${variant}`, () => {
        const u0 = [0.0, 0.26, 0.48, 0.14, 0.36, 0.05][variant]
        const u1 = u0 + [0.44, 0.5, 0.52, 0.62, 0.38, 0.58][variant]
        const hs = [1.0, 0.88, 1.12, 0.94, 1.22, 0.8][variant]
        const bend = [0.28, 0.2, 0.36, 0.24, 0.15, 0.33][variant]
        const flip = variant & 1
        const win = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
          const uv = g.attributes.uv
          for (let i = 0; i < uv.count; i++) {
            const u = uv.getX(i)
            uv.setX(i, flip ? lerp(u1, u0, u) : lerp(u0, u1, u))
          }
          uv.needsUpdate = true
          return g
        }
        const a = win(new THREE.PlaneGeometry(w, h * hs))
        a.translate(0, (h * hs) / 2, 0)
        const l = a.clone()
        l.rotateY(bend)
        l.translate(-w * 0.42, 0, 0)
        const r = a.clone()
        r.rotateY(-bend)
        r.translate(w * 0.42, 0, 0)
        return mergeGeometries([a, l, r])
      })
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

    /**
     * DEPTH BANDS MUST BE VALUE-SEPARATED, AND THE OLD LADDER RAN BACKWARDS.
     * Tone means were near 1.01, mid 0.95, far 0.90 — the *near* wood was the
     * lightest, fighting the aerial perspective instead of setting it up. Aerial
     * perspective LIFTS distance, so the albedo ladder has to descend toward the
     * camera: near 0.66, mid 0.84, far 1.00.
     */
    /**
     * `tone` is now a NARROW per-band spread with a wide per-instance jitter on
     * top. The old ladder was doing the aerial perspective's job by hand — badly,
     * because a flat albedo multiplier cannot desaturate and cannot add blue.
     * Depth now comes from `aerialPerspective`; the bands only carry the species
     * difference, and `form` drops with distance so a horizon wood stops
     * cobbling into pebbles.
     */
    /**
     * `crown` is set so one blob subtends roughly what an 8 m tree crown does at
     * that band's typical viewing distance. Card metres per texel: near
     * 34/512 = 0.066, mid 78/512 = 0.152, far 132/512 = 0.258, so the same 8 m
     * crown wants radius ~60, ~26 and ~15 texels against a 5-20 base.
     */
    const bands: MassBand[] = [
      {
        mode: 'track',
        r0: 190,
        r1: 520,
        n: 460,
        w: 34,
        h: 13,
        key: 'near',
        tex: {
          dark: [34, 43, 31],
          lit: [92, 103, 71],
          chew: 130,
          form: 1.0,
          hue: 0.13,
          crown: 2.3,
        },
        tone: [0.6, 0.84],
      },
      {
        mode: 'track',
        r0: 380,
        r1: 1250,
        n: 300,
        w: 78,
        h: 21,
        key: 'mid',
        tex: {
          dark: [46, 56, 40],
          lit: [92, 103, 70],
          chew: 150,
          form: 0.86,
          hue: 0.26,
          crown: 1.7,
          blobs: 1150,
        },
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
        tex: {
          dark: [56, 66, 58],
          lit: [92, 101, 84],
          chew: 180,
          form: 0.64,
          hue: 0.2,
          crown: 1.35,
          blobs: 1500,
        },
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
        if (this._sampleField(x, z).d < 62) continue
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
  _cityGeometry(this: Environment, kind: number): THREE.BufferGeometry {
    return assets.geometry(`env/city-${kind}`, () => {
      const k = new Kit(1 / 8)
      if (kind === 0) {
        k.box(34, 52, 22, { y: 26 })
        k.box(35.2, 1.1, 23.2, { y: 52.4, colour: 0xa9b0b6 })
        k.box(14, 3.4, 10, { y: 54.3, x: -5, colour: 0x99a0a6 })
        k.box(1.0, 7.0, 1.0, { y: 56.0, x: 9, colour: 0x8b9298 })
      } else if (kind === 1) {
        k.box(30, 34, 26, { y: 17 })
        k.box(24, 30, 21, { y: 49 })
        k.box(17, 26, 15, { y: 77 })
        k.box(18, 1.2, 16, { y: 90.4, colour: 0xa9b0b6 })
        k.cyl(0.55, 16, 6, { y: 98.5, colour: 0x8b9298 })
      } else if (kind === 2) {
        k.box(62, 11, 34, { y: 5.5, colour: 0xc4c7c2 })
        k.box(63.4, 1.6, 35.4, { y: 11.6, colour: 0x9ba1a5 })
        for (let i = -1; i <= 1; i++) {
          k.box(4.4, 1.1, 33, { x: i * 15, y: 12.5, colour: 0xb6bcc0 })
        }
        k.box(9, 4.2, 7, { x: 24, y: 2.1, colour: 0xb0b4b0 })
      } else if (kind === 3) {
        for (let i = 0; i < 4; i++) {
          k.cyl(4.6, 26, 12, { x: (i - 1.5) * 10.2, y: 13, colour: 0xcbcec8 })
          k.cyl(4.8, 1.4, 12, {
            x: (i - 1.5) * 10.2,
            y: 26.3,
            colour: 0x9ea4a8,
          })
        }
        k.box(44, 6, 12, { y: 3, z: 10, colour: 0xa8aca8 })
      } else if (kind === 4) {
        k.cyl(3.6, 78, 14, { y: 39, r2: 2.2 })
        for (let i = 0; i < 3; i++)
          k.cyl(2.55 + i * 0.28, 5.0, 14, { y: 66 - i * 18, colour: 0xb4623c })
        k.box(16, 9, 12, { y: 4.5, z: 9, colour: 0xa5a9a5 })
      } else if (kind === 6) {
        for (let i = 0; i < 7; i++) {
          const w = 8.5 + (i % 3) * 1.4
          k.box(w, 7.2 + (i % 2) * 1.1, 10.5, {
            x: (i - 3) * 9.6,
            y: 3.6,
            colour: 0xb8b2a6,
          })
          k.box(w + 0.6, 0.35, 6.0, {
            x: (i - 3) * 9.6,
            y: 8.6,
            z: -2.5,
            rx: 0.52,
            colour: 0x7a6a5c,
          })
          k.box(w + 0.6, 0.35, 6.0, {
            x: (i - 3) * 9.6,
            y: 8.6,
            z: 2.5,
            rx: -0.52,
            colour: 0x8b7b6c,
          })
          k.box(0.9, 1.6, 0.9, {
            x: (i - 3) * 9.6 + 2.6,
            y: 10.6,
            colour: 0x9c8f80,
          })
        }
      } else if (kind === 7) {
        k.box(74, 9.5, 40, { y: 4.75, colour: 0xb4b8b4 })
        for (let i = 0; i < 6; i++) {
          k.box(74, 0.4, 5.2, {
            y: 10.9,
            z: (i - 2.5) * 6.6 - 1.4,
            rx: 0.62,
            colour: 0xa2a8ac,
          })
          k.box(74, 3.2, 0.3, {
            y: 11.1,
            z: (i - 2.5) * 6.6 + 1.6,
            colour: 0x6f7c85,
          })
        }
        k.cyl(2.4, 30, 12, { x: -30, y: 15, z: 16, r2: 1.9, colour: 0xc0bcb2 })
        k.box(16, 4.0, 9, { x: 30, y: 2.0, z: 24, colour: 0xaeb2ae })
      } else {
        k.box(23, 118, 23, { y: 59, colour: 0x9fb0bd })
        k.box(24.4, 1.4, 24.4, { y: 118.9, colour: 0xa9b0b6 })
        k.box(11, 5.0, 11, { y: 121.8, colour: 0x939aa0 })
        k.cyl(0.5, 22, 6, { y: 135.5, colour: 0x8b9298 })
        k.box(38, 13, 34, { y: 6.5, colour: 0xb2b7ba })
      }
      return k.build()
    })
  },
  _facadeTexture(this: Environment): THREE.CanvasTexture {
    return canvasTexture(
      'env/facade',
      256,
      256,
      (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        const r = makeRng(hashSeed('facade'))
        ctx.fillStyle = '#b9bcbd'
        ctx.fillRect(0, 0, w, h)
        const bays = 4,
          floors = 4
        const bw = w / bays,
          fh = h / floors
        for (let f = 0; f < floors; f++) {
          ctx.fillStyle = `rgb(${152 + Math.floor(r() * 14)},${156 + Math.floor(r() * 14)},${158 + Math.floor(r() * 14)})`
          ctx.fillRect(0, f * fh, w, fh * 0.3)
          for (let b = 0; b < bays; b++) {
            const gx = b * bw + bw * 0.16,
              gy = f * fh + fh * 0.34
            const gw = bw * 0.68,
              gh = fh * 0.52
            const lit = 0.3 + r() * 0.42
            ctx.fillStyle = `rgb(${Math.round(96 * lit + 34)},${Math.round(112 * lit + 40)},${Math.round(132 * lit + 48)})`
            ctx.fillRect(gx, gy, gw, gh)
            ctx.fillStyle = 'rgba(0,0,0,0.28)'
            ctx.fillRect(gx, gy, gw, gh * 0.16)
            if (r() < 0.22) {
              ctx.fillStyle = 'rgba(226,224,214,0.62)'
              ctx.fillRect(gx, gy, gw, gh * (0.25 + r() * 0.4))
            }
            ctx.fillStyle = 'rgba(255,255,255,0.14)'
            ctx.fillRect(gx + gw * 0.46, gy, Math.max(1, gw * 0.05), gh)
          }
        }
        ctx.fillStyle = 'rgba(255,255,255,0.16)'
        for (let b = 0; b <= bays; b++) ctx.fillRect(b * bw - 1, 0, 2, h)
        // PILASTARS. A 256 px tile of window detail mips to a flat grey by 1 km,
        // vertical band survives the mip chain and reads as "building" at 3 km.
        for (let b = 0; b < bays; b += 2) {
          ctx.fillStyle = 'rgba(255,255,255,0.11)'
          ctx.fillRect(b * bw, 0, bw * 0.3, h)
          ctx.fillStyle = 'rgba(28,34,40,0.13)'
          ctx.fillRect(b * bw + bw * 0.3, 0, bw * 0.14, h)
        }
        ctx.globalAlpha = 0.1
        for (let i = 0; i < 40; i++) {
          ctx.fillStyle = r() < 0.5 ? '#5c6166' : '#e6e8e6'
          ctx.fillRect(r() * w, 0, 1 + r() * 3, h)
        }
        ctx.globalAlpha = 1
      },
    )
  },
  _buildDistantBuildings(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Skyline'
    const rng = this.rng

    const facade = this._facadeTexture()
    const cityMaps = assets.get('env/cityMaps', () =>
      setRepeat(cloneMaps(concrete.create({ stain: 0.4, key: 'city' })), 1, 1),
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
        _v.y = this.terrainHeightAt(_v.x, _v.z) - 2.5
        const s = lerp(b.s0, b.s1, Math.pow(rng(), 1.4))
        _v2.set(
          s * (0.82 + rng() * 0.42),
          s * (0.78 + rng() * 0.55),
          s * (0.82 + rng() * 0.42),
        )
        _q.setFromAxisAngle(UP, rng() * Math.PI * 2)
        _m.compose(_v, _q, _v2)
        let list = buckets.get(kind)
        if (!list) buckets.set(kind, (list = { m: [], c: [] }))
        list.m.push(_m.clone())

        const g = b.tone[0] + rng() * b.tone[1]
        const cool = 0.94 + rng() * 0.16
        list.c.push(g * (2.0 - cool) * 0.98, g, g * cool)
      }
      for (const [kind, list] of buckets) {
        const inst = new THREE.InstancedMesh(
          this._cityGeometry(kind),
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
    setShadows(group, false, false)
    return group
  },
}

function carParkGeometry(): THREE.BufferGeometry {
  return assets.geometry('env/parkcar', () => {
    const k = new Kit(0.5)
    k.box(1.78, 0.62, 4.28, { y: 0.66 }) // body
    k.box(1.66, 0.52, 2.35, { y: 1.2, z: 0.1, colour: 0x5c6469 }) // glass house
    k.box(1.72, 0.1, 2.1, { y: 1.46, z: 0.1, colour: 0xdadedb }) // roof highlight
    for (const [x, z] of [
      [-0.82, -1.42],
      [0.82, -1.42],
      [-0.82, 1.42],
      [0.82, 1.42],
    ]) {
      k.cyl(0.31, 0.2, 8, { x, y: 0.31, z, rz: Math.PI / 2, colour: 0x1c1e20 })
    }
    return k.build()
  })
}

function coachGeometry(): THREE.BufferGeometry {
  return assets.geometry('env/coach', () => {
    const k = new Kit(0.35)
    k.box(2.55, 2.35, 12.0, { y: 1.85 })
    k.box(2.58, 0.9, 9.6, { y: 2.35, z: -0.6, colour: 0x39434a }) // window band
    k.box(2.3, 0.9, 0.1, { y: 2.35, z: -5.95, colour: 0x2f3a42 }) // screen
    k.box(2.62, 0.16, 12.1, { y: 3.02, colour: 0xd6dad6 })
    for (const z of [-4.2, 3.4, 4.6]) {
      k.cyl(0.5, 0.28, 10, {
        x: -1.15,
        y: 0.5,
        z,
        rz: Math.PI / 2,
        colour: 0x1a1c1e,
      })
      k.cyl(0.5, 0.28, 10, {
        x: 1.15,
        y: 0.5,
        z,
        rz: Math.PI / 2,
        colour: 0x1a1c1e,
      })
    }
    return k.build()
  })
}
