import { spriteMaterial } from 'tinker-share/shaders/environment/spectators'
import { wavingFlag } from 'tinker-share/shaders/environment/wavingFlag'
/**
 * Grandstands, the crowd and the people on the infield.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  grandstandMaterial,
  grandstandModuleGeometry,
} from 'tinker-share/models/environments/trackside/grandstandModule'
import {
  grandstandScreenGeometry,
  grandstandScreenMaterial,
} from 'tinker-share/models/environments/trackside/grandstandScreen'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import {
  crowd,
  CROWD_COLS,
  CROWD_ROWS,
} from 'tinker-share/textures/sprites/crowd'

import {
  type CrowdSeat,
  type FlagPlacement,
  type StandPlacement,
  UP,
  _col,
  _m,
  _one,
  _q,
  _qb,
  _v,
  _v2,
} from '../environment/common'

import {
  FIGURE_POSES,
  SKIN_TONES,
  figureGeometry,
  figureMaterial,
} from 'tinker-share/models/characters/people'
import {
  DISPLAY,
  boardMaterial,
  canvasTexture,
  flagTexture,
} from '../environment/textures'
import type { Environment } from '../environment'
export const standsPart = {
  _standModuleGeometry(this: Environment): THREE.BufferGeometry {
    return assets.geometry('env/standModule', grandstandModuleGeometry)
  },
  /**
   * WHERE THE STANDS GO.
   *
   * A grand prix main straight is walled: the pit building runs one side and an
   * unbroken tiered stand runs the other, from well before the line to well
   * after it. So the main stand is placed by ARC LENGTH, not by a fraction, as
   * one 12-module 365 m run on the non-pit side straddling s = 0, with a
   * shorter opposing run on the pit side past the end of the garages. `side` is
   * explicit where it matters: deriving it from curvature on a straight always
   * returned +1, which is why nothing ever landed opposite the pits.
   *
   * SETBACK IS A LIGHTING DECISION. On the `grid` clock the sun sits at azimuth
   * EXACTLY along the straight's `right` axis — measured, `sunDir . right = 1.00`
   * — and 31 degrees up, so the main stand's 19.75 m roof fascia throws a
   * 32.7 m bar of shadow across the racing surface. `out` is therefore a
   * per-run setback in metres and the main straight carries 16 of it:
   * 27.5 + 16 - 32.7 = +10.8, i.e. the terminator lands 3 m OUTBOARD of the
   * right-hand white line and the grid is lit. Anyone re-timing the `grid` shot
   * must re-check this number.
   */

  _standPlacements(this: Environment): StandPlacement[] {
    const c = this.circuit
    const L = c.length
    const spots: (
      | { s: number; f?: undefined; mods: number; side?: number; out?: number }
      | { f: number; s?: undefined; mods: number; side?: number; out?: number }
    )[] = [
      { s: -30, mods: 12, side: 1, out: 16 },
      { s: 300, mods: 4, side: 1, out: 16 },
      { s: 268, mods: 3, side: -1 },
      { f: 0.155, mods: 4 },
      { f: 0.335, mods: 3 },
      { f: 0.505, mods: 4 },
      { f: 0.665, mods: 3 },
      { f: 0.845, mods: 4 },
    ]
    const out = []
    for (const spot of spots) {
      const s0 = c.wrapS(spot.s !== undefined ? spot.s : spot.f * L)
      const sm0 = c.sampleAt(s0)
      const side =
        spot.side ??
        (Math.abs(sm0.curvature) > 0.001 ? -Math.sign(sm0.curvature) : 1)
      for (let m = 0; m < spot.mods; m++) {
        // 29.2, not 30.4: the module is exactly 30 m wide, and modules are spaced
        // along ARC length while their walls are chords, so the old 40 cm surplus
        const s = c.wrapS(s0 + (m - (spot.mods - 1) / 2) * 29.2)
        const i = c.sampleIndex(s)
        const sm = c.samples[i]
        const dist =
          this.corr.barrier[this._ci(i, side)] + 9.0 + (spot.out ?? 0)
        _v.copy(sm.position).addScaledVector(sm.right, side * dist)
        _v.y = this._vergeY(i, side, side * dist)
        out.push({ p: _v.clone(), sm, side, s })
      }
    }
    return out
  },
  _buildGrandstands(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Grandstands'
    const geo = this._standModuleGeometry()
    const mat = assets.material('env/stand', grandstandMaterial)

    this._stands = this._standPlacements()
    /**
     * ONE DRAW CALL FOR THE WHOLE RING. The main straight needs a dozen modules
     * on its own and the row was one `Mesh` each. `environment.grandstands` is a
     * documented contract (`audio/engine.js` builds its occlusion boxes off it),
     * so the list survives as invisible proxies carrying the same geometry and
     * world matrix — `Box3.setFromObject` does not test visibility, and an
     * invisible child costs nothing to render.
     */
    const stands = new THREE.InstancedMesh(geo, mat, this._stands.length)
    stands.name = 'StandModules'
    stands.castShadow = true
    stands.receiveShadow = true
    this._stands.forEach((st, i) => {
      this._faceTrack(st.sm, st.side, _q)
      _m.compose(st.p, _q, _one)
      stands.setMatrixAt(i, _m)
      const proxy = new THREE.Object3D()
      proxy.position.copy(st.p)
      proxy.quaternion.copy(_q)
      proxy.visible = false
      const shell = new THREE.Mesh(geo, mat)
      shell.visible = false
      proxy.add(shell)
      group.add(proxy)
      this.grandstands.push(proxy)
    })
    stands.instanceMatrix.needsUpdate = true
    group.add(stands)

    const ROWS = 20,
      RISE = 0.48
    const roofY = 2.2 + ROWS * RISE * 1.5 + 1.4 + 0.95
    const bannerGeo = new THREE.PlaneGeometry(30, 1.6)
    const bannerMat = boardMaterial(
      'env/standBanner',
      'env/boardStand',
      { panels: 5, aspect: 3.75, seed: 19, height: 192 },
      { roughness: 0.55 },
    )
    const banners = new THREE.InstancedMesh(
      bannerGeo,
      bannerMat,
      this._stands.length,
    )
    this._stands.forEach((st, i) => {
      this._faceTrack(st.sm, st.side, _q)
      _v.copy(st.p)
        .addScaledVector(UP, roofY)
        .addScaledVector(st.sm.right, -st.side * 1.4)
      _m.compose(_v, _q, _one)
      banners.setMatrixAt(i, _m)
    })
    banners.instanceMatrix.needsUpdate = true
    group.add(banners)

    const frontGeo = new THREE.PlaneGeometry(30, 0.86)
    const frontMat = boardMaterial(
      'env/standFront',
      'env/boardStandFront',
      { panels: 7, aspect: 4.3, seed: 53, height: 160, mix: 0.14 },
      { roughness: 0.55 },
    )
    const fronts = new THREE.InstancedMesh(
      frontGeo,
      frontMat,
      this._stands.length,
    )
    this._stands.forEach((st, i) => {
      this._faceTrack(st.sm, st.side, _q)
      _v.copy(st.p)
        .addScaledVector(UP, 2.74)
        .addScaledVector(st.sm.right, -st.side * 0.42)
      _m.compose(_v, _q, _one)
      fronts.setMatrixAt(i, _m)
    })
    fronts.instanceMatrix.needsUpdate = true
    group.add(fronts)

    const screenGeo = assets.geometry('env/bigscreen', grandstandScreenGeometry)
    const screenMat = assets.material(
      'env/bigscreenMat',
      grandstandScreenMaterial,
    )
    const panelMat = assets.material('env/bigscreenPanel', () => {
      const tex = canvasTexture('env/screenFeed', 512, 320, (ctx, w, h) => {
        ctx.fillStyle = '#0e1216'
        ctx.fillRect(0, 0, w, h)
        const g = ctx.createLinearGradient(0, 0, 0, h * 0.52)
        g.addColorStop(0, '#54687e')
        g.addColorStop(1, '#8b9aa6')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h * 0.52)
        ctx.fillStyle = '#3a3d42'
        ctx.fillRect(0, h * 0.52, w, h * 0.48)
        ctx.fillStyle = '#4b4e53'
        ctx.beginPath()
        ctx.moveTo(w * 0.18, h)
        ctx.lineTo(w * 0.42, h * 0.52)
        ctx.lineTo(w * 0.58, h * 0.52)
        ctx.lineTo(w * 0.86, h)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = '#a8302f'
        ctx.beginPath()
        ctx.moveTo(w * 0.3, h * 0.86)
        ctx.lineTo(w * 0.44, h * 0.7)
        ctx.lineTo(w * 0.62, h * 0.7)
        ctx.lineTo(w * 0.7, h * 0.86)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = '#15181c'
        ctx.fillRect(w * 0.3, h * 0.855, w * 0.4, h * 0.045)
        ctx.fillStyle = 'rgba(12,16,20,0.85)'
        ctx.fillRect(0, h * 0.9, w, h * 0.1)
        ctx.fillStyle = '#d8dde2'
        ctx.font = `700 ${Math.round(h * 0.062)}px ${DISPLAY}`
        ctx.textBaseline = 'middle'
        ctx.fillText('P1  REN   1:22.418', w * 0.03, h * 0.951)
        ctx.fillStyle = '#e8c21c'
        ctx.fillRect(0, h * 0.895, w * 0.012, h * 0.105)
        ctx.fillStyle = 'rgba(0,0,0,0.16)'
        for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1)
        for (let x = 0; x < w; x += 4) ctx.fillRect(x, 0, 1, h)
      })
      return new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.34,
        roughness: 0.42,
        metalness: 0.0,
        envMapIntensity: 0.3,
      })
    })
    // not silently move them.
    const screenSpots = [this._stands[11], this._stands[24]].filter(Boolean)
    for (const st of screenSpots) {
      const q = this._faceTrack(st.sm, st.side, new THREE.Quaternion())
      _v.copy(st.p).addScaledVector(st.sm.right, -st.side * 26)
      _v.y = this.terrainHeightAt(_v.x, _v.z) + 6.4
      const frame = new THREE.Mesh(screenGeo, screenMat)
      frame.position.copy(_v)
      frame.quaternion.copy(q)
      frame.castShadow = true
      frame.name = 'BigScreen'
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 7.6), panelMat)
      panel.position
        .copy(_v)
        .addScaledVector(_v2.copy(st.sm.right).multiplyScalar(-st.side), 0.38)
        .addScaledVector(UP, 4.1)
      panel.quaternion.copy(q)
      group.add(frame, panel)
    }
    return group
  },
  _buildCrowd(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Crowd'
    const c = this.circuit
    const rng = this.rng
    const ROWS = 20,
      RISE = 0.48,
      TREAD = 0.92
    const perRow = this.detail === 'low' ? 24 : 38
    const seats: CrowdSeat[] = []

    for (const st of this._stands!) {
      const q = this._faceTrack(st.sm, st.side, new THREE.Quaternion())
      const basis = new THREE.Matrix4().makeRotationFromQuaternion(q)
      for (let r = 0; r < ROWS; r++) {
        for (let k = 0; k < perRow; k++) {
          if (rng() < 0.09 + 0.18 * (r / ROWS)) continue
          const seatX =
            (k - (perRow - 1) / 2) * (29 / perRow) + (rng() - 0.5) * 0.22
          if (Math.abs(Math.abs(seatX) - 7.5) < 1.15) continue
          const standing = rng() < 0.34
          const rowT = r / (ROWS - 1)
          const local = new THREE.Vector3(
            seatX,
            2.2 + r * RISE + 0.74,
            -0.65 -
              r * TREAD -
              0.14 +
              (rng() - 0.5) * 0.1 +
              (standing ? 0.3 : 0),
          )
          local.applyMatrix4(basis).add(st.p)
          seats.push({
            p: local,
            q,
            flag: rng() < 0.03,
            scale: standing ? 1.24 + rng() * 0.12 : 0.94 + rng() * 0.1,
            lit: 1.14 - 0.48 * Math.pow(rowT, 0.72),
          })
        }
      }
    }

    for (const f of [0.09, 0.19, 0.24, 0.35, 0.44, 0.52, 0.6, 0.7, 0.78, 0.9]) {
      const s0 = f * c.length
      for (let k = 0; k < 700; k++) {
        const s = c.wrapS(s0 + (rng() - 0.5) * 200)
        const i = c.sampleIndex(s)
        const sm = c.samples[i]
        const side =
          Math.abs(sm.curvature) > 0.001 ? -Math.sign(sm.curvature) : 1
        if (this.corr.skip[this._ci(i, side)]) continue
        const lat =
          side * (this.corr.barrier[this._ci(i, side)] + 2.5 + rng() * 12)
        _v.copy(sm.position).addScaledVector(sm.right, lat)
        _v.addScaledVector(sm.tangent, (rng() - 0.5) * c.step)
        _v.y = this._vergeY(i, side, lat) + 0.02
        seats.push({
          p: _v.clone(),
          q: this._faceTrack(sm, side, new THREE.Quaternion()),
          flag: rng() < 0.05,
          scale: 1.55,
        })
      }
    }

    if (seats.length) {
      // adult with a raised head is ~1.30 m of visible card.
      const geo = new THREE.PlaneGeometry(0.8, 1.3)
      geo.translate(0, 0.6, 0)
      const cells = new Float32Array(seats.length * 2)
      const tints = new Float32Array(seats.length * 3)
      const phase = new Float32Array(seats.length)
      const uTime = { value: 0 }
      this.animated.push(uTime)
      const inst = new THREE.InstancedMesh(
        geo,
        spriteMaterial(crowd.create({}), uTime, 0.72),
        seats.length,
      )
      for (let i = 0; i < seats.length; i++) {
        const s = seats[i]
        const sc = s.scale ?? 1
        _m.compose(s.p, s.q, _v.set(sc, sc, sc))
        inst.setMatrixAt(i, _m)
        const cell = Math.floor(rng() * CROWD_COLS * CROWD_ROWS)
        cells[i * 2] = (cell % CROWD_COLS) / CROWD_COLS
        cells[i * 2 + 1] = Math.floor(cell / CROWD_COLS) / CROWD_ROWS
        // saturation threw that palette away and repainted all ~4000 spectators
        // in pure spectrum. The tint exists only to stop 60 atlas cells reading
        if (rng() < 0.12)
          _col.setHSL(rng(), 0.42 + rng() * 0.2, 0.5 + rng() * 0.14)
        else
          _col.setHSL(
            0.07 + rng() * 0.07,
            0.04 + rng() * 0.1,
            0.58 + rng() * 0.28,
          )
        const lf = s.lit ?? 1
        _col.multiplyScalar(lf)
        tints[i * 3] = _col.r
        tints[i * 3 + 1] = _col.g
        tints[i * 3 + 2] = _col.b
        phase[i] = rng()
      }
      geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 2))
      geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 3))
      geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1))
      inst.instanceMatrix.needsUpdate = true
      inst.frustumCulled = false
      inst.name = 'Spectators'
      this.crowd = inst
      group.add(inst)
    }

    const flagged = seats.filter((s) => s.flag)
    if (flagged.length)
      group.add(this._flagField(flagged, 0.62, 0.4, 0.31, 1.52, 4))
    return group
  },
  _flagField(
    this: Environment,
    list: FlagPlacement[],
    w: number,
    h: number,
    ox: number,
    oy: number,
    cells: number,
    oz = 0,
  ): THREE.InstancedMesh {
    const g = new THREE.PlaneGeometry(w, h, 5, 1)
    g.translate(ox + w / 2, oy, oz)
    const phase = new Float32Array(list.length)
    const cell = new Float32Array(list.length)
    const uTime = { value: 0 }
    this.animated.push(uTime)
    const mat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, THREE.UniformsLib.fog, {
        uMap: { value: flagTexture() },
        uLight: { value: new THREE.Color(1.06, 1.04, 0.99) },
        uWidth: { value: w },
        uTime,
      }),
      vertexShader: wavingFlag.vertexShader,
      fragmentShader: wavingFlag.fragmentShader,
      side: THREE.DoubleSide,
      fog: true,
    })
    const inst = new THREE.InstancedMesh(g, mat, list.length)
    for (let i = 0; i < list.length; i++) {
      _m.compose(list[i].p, list[i].q, _one)
      inst.setMatrixAt(i, _m)
      phase[i] = this.rng()
      cell[i] = list[i].cell ?? Math.floor(this.rng() * cells)
    }
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1))
    g.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 1))
    inst.instanceMatrix.needsUpdate = true
    inst.frustumCulled = false
    return inst
  },
  _person(
    this: Environment,
    p: THREE.Vector3,
    q: THREE.Quaternion,
    kit: number,
    pose: number,
    yaw = 0,
    scale = 1,
    fill = 0,
  ): void {
    this._people.push({
      p: p.clone ? p.clone() : p,
      q,
      kit,
      pose,
      yaw,
      scale,
      fill,
    })
  },
  _buildPeople(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'People'
    const mat = assets.material('env/figureMat', figureMaterial)
    const rng = makeRng(hashSeed('people'))
    for (let pose = 0; pose < FIGURE_POSES; pose++) {
      const list = this._people.filter((f) => f.pose === pose)
      if (!list.length) continue
      const geo = assets.geometry(`env/figure-${pose}`, () =>
        figureGeometry(pose),
      )
      const inst = new THREE.InstancedMesh(geo, mat, list.length)
      inst.castShadow = true
      inst.receiveShadow = true
      inst.name = `People-${pose}`
      const kit = new Float32Array(list.length * 3)
      const skin = new Float32Array(list.length * 3)
      const fill = new Float32Array(list.length)
      for (let i = 0; i < list.length; i++) {
        const f = list[i]
        fill[i] = f.fill ?? 0
        const sc = f.scale * (0.94 + rng() * 0.1)
        _qb.copy(f.q).multiply(_q.setFromAxisAngle(UP, f.yaw))
        _m.compose(f.p, _qb, _v.set(sc, sc, sc))
        inst.setMatrixAt(i, _m)
        _col.setHex(f.kit, THREE.SRGBColorSpace)
        kit[i * 3] = _col.r
        kit[i * 3 + 1] = _col.g
        kit[i * 3 + 2] = _col.b
        _col.setHex(
          SKIN_TONES[Math.floor(rng() * SKIN_TONES.length)],
          THREE.SRGBColorSpace,
        )
        skin[i * 3] = _col.r
        skin[i * 3 + 1] = _col.g
        skin[i * 3 + 2] = _col.b
      }
      geo.setAttribute('aKit', new THREE.InstancedBufferAttribute(kit, 3))
      geo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3))
      geo.setAttribute('aFill', new THREE.InstancedBufferAttribute(fill, 1))
      inst.instanceMatrix.needsUpdate = true
      group.add(inst)
    }
    return group
  },
}
