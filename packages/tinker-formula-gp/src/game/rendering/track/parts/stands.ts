import {
  screenFeedTexture,
  timingBoardTexture,
} from '../environment/staticTextures'
import { boardOptions } from '../../textures/boardOptions'
import { spriteMaterial } from 'tinker-share/shaders/environment/spectators'
import { wavingFlag } from 'tinker-share/shaders/environment/wavingFlag'
/** Grandstands, the crowd and the people on the infield. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  GRANDSTAND_WIDTH,
  grandstandMaterial,
  grandstandModuleGeometry,
} from 'tinker-share/models/environments/trackside/grandstandModule'
import {
  grandstandScreenGeometry,
  grandstandScreenMaterial,
} from 'tinker-share/models/environments/trackside/grandstandScreen'
import { makeRng, hashSeed } from 'tinker-share/lib/textures/noise'
import {
  crowd,
  CROWD_COLS,
  CROWD_ROWS,
} from 'tinker-share/textures/sprites/crowd'

import {
  type CrowdSeat,
  type PersonPlacement,
  type FlagPlacement,
  type StandPlacement,
  STAND_BACK,
  STAND_FRONT,
  _col,
  _m,
  _one,
  _q,
  _qb,
  _v,
  _v2,
} from '../environment/common'
import { UP } from '../../../circuit/layout'

import {
  CREW_STYLES,
  FIGURE_STYLES,
  SKIN_TONES,
  figureGeometry,
  figureMaterial,
} from 'tinker-share/models/characters/people'
import { boardMaterial, flagTexture } from '../environment/textures'
import type { Environment } from '../environment'
import { surveyPlot } from './foundations'
export const standsPart = {
  _standModuleGeometry(this: Environment): THREE.BufferGeometry {
    return assets.geometry('env/standModule', grandstandModuleGeometry)
  },
  /**
   * Stands are placed by arc length, not lap fraction: one 12-module 365 m main
   * stand straddles s = 0 on the non-pit side with a shorter opposing run on the
   * pit side, and `side` is explicit where curvature on a straight would always return +1.
   * Setback is a lighting decision: on the `grid` clock the sun lies exactly along
   * `right` (sunDir . right = 1.00) at 31 degrees up, so the 19.75 m roof fascia
   * throws a 32.7 m shadow bar and 16 m of setback (27.5 + 16 - 32.7 = +10.8)
   * leaves the terminator 3 m outboard of the right-hand white line, keeping the grid lit.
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
    const out: StandPlacement[] = []
    const point = new THREE.Vector3()
    const footprint = {
      width: GRANDSTAND_WIDTH,
      depth: STAND_FRONT + STAND_BACK,
      z: (STAND_FRONT - STAND_BACK) / 2,
    }
    for (const spot of spots) {
      let s0 = c.wrapS(spot.s !== undefined ? spot.s : spot.f * L)
      if (spot.f !== undefined) {
        // Nudge lap-fraction stands toward the straightest spot nearby so long
        // rows don't sit tangentially across tight hairpins facing away from the road.
        let bestS = s0
        let bestK = Math.abs(c.sampleAt(s0).curvature)
        const searchSpan = Math.min(220, L * 0.045)
        for (let ds = -searchSpan; ds <= searchSpan; ds += 16) {
          const cand = c.wrapS(s0 + ds)
          const k = Math.abs(c.sampleAt(cand).curvature)
          if (k < bestK) {
            bestK = k
            bestS = cand
          }
        }
        s0 = bestS
      }
      const sm0 = c.sampleAt(s0)
      if (spot.s !== undefined && spot.s > 0 && Math.abs(sm0.curvature) > 0.005)
        continue
      const flatTan = sm0.tangent.clone().setY(0).normalize()
      const flatRight = new THREE.Vector3()
        .crossVectors(flatTan, UP)
        .normalize()
      const sm = { ...sm0, tangent: flatTan, right: flatRight }
      const side =
        spot.side ??
        (Math.abs(sm0.curvature) > 0.001 ? -Math.sign(sm0.curvature) : 1)
      const outward = sm.right.clone().multiplyScalar(side)
      const halfSpan = (spot.mods * GRANDSTAND_WIDTH) / 2
      let edge = 0
      // Keep the whole straight row, including its outermost module ends, outside the curved barrier.
      for (
        let offset = -halfSpan - 15;
        offset <= halfSpan + 15;
        offset += c.step
      ) {
        const i = c.sampleIndex(s0 + offset)
        const sample = c.samples[i]
        const barrier = this._outerBarrierWidth(i, side)
        point
          .copy(sample.position)
          .addScaledVector(sample.right, side * barrier)
        edge = Math.max(edge, point.sub(sm.position).dot(outward))
      }
      const centre = sm.position
        .clone()
        .addScaledVector(outward, edge + 9 + (spot.out ?? 0))
      const yaw = this._faceTrack(sm, side)
      // Keep adjacent modules level, but step down or break the row before
      // a low module would need a tall retaining wall.
      const row: StandPlacement[] = []
      let base = -Infinity
      let lowest = Infinity
      const finishRow = () => {
        for (const stand of row) {
          stand.p.y = base
          stand.foundationDepth = base - stand.foundationDepth
          out.push(stand)
        }
        row.length = 0
        base = -Infinity
        lowest = Infinity
      }
      for (let m = 0; m < spot.mods; m++) {
        const offset = (m - (spot.mods - 1) / 2) * GRANDSTAND_WIDTH
        const p = centre.clone().addScaledVector(sm.tangent, offset)
        const site = surveyPlot(this, p, yaw, footprint, 4, 1.2)
        if (
          !site ||
          Math.max(base, site.top) - Math.min(lowest, site.bottom) > 1.6
        )
          finishRow()
        if (!site || site.top - site.bottom > 1.6) continue
        base = Math.max(base, site.top)
        lowest = Math.min(lowest, site.bottom)
        row.push({ p, sm, side, foundationDepth: site.bottom })
      }
      finishRow()
    }
    return out
  },
  _buildGrandstands(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'Grandstands'
    const geo = this._standModuleGeometry()
    const mat = assets.material('env/stand', grandstandMaterial)

    this._stands = this._standPlacements()
    // Audio keeps one invisible proxy per stand while the renderer partitions
    // the visible instances into cells.
    const stands = new THREE.InstancedMesh(geo, mat, this._stands.length)
    const foundations = new THREE.InstancedMesh(
      new THREE.BoxGeometry(GRANDSTAND_WIDTH, 1, STAND_BACK + STAND_FRONT),
      assets.material(
        'env/standFoundation',
        () => new THREE.MeshStandardMaterial({ color: 0x92979c, roughness: 1 }),
      ),
      this._stands.length,
    )
    foundations.name = 'StandFoundations'
    foundations.castShadow = foundations.receiveShadow = true
    stands.name = 'StandModules'
    stands.castShadow = true
    stands.receiveShadow = true
    this._stands.forEach((st, i) => {
      this._faceTrack(st.sm, st.side, _q)
      _m.compose(st.p, _q, _one)
      stands.setMatrixAt(i, _m)
      _v.copy(st.p).addScaledVector(
        st.sm.right,
        (st.side * (STAND_BACK - STAND_FRONT)) / 2,
      )
      _v.y -= st.foundationDepth / 2
      _m.compose(_v, _q, _v2.set(1, st.foundationDepth, 1))
      foundations.setMatrixAt(i, _m)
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
    foundations.instanceMatrix.needsUpdate = true
    group.add(stands, foundations)

    const ROWS = 20,
      RISE = 0.48
    const roofY = 2.2 + ROWS * RISE * 1.5 + 1.4 + 0.95
    const bannerGeo = new THREE.PlaneGeometry(GRANDSTAND_WIDTH - 0.16, 1.56)
    const advertSurface = {
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }
    const bannerMat = boardMaterial(
      'env/standBanner',
      'env/boardStand',
      boardOptions['env/boardStand'],
      advertSurface,
    )
    const banners = new THREE.InstancedMesh(
      bannerGeo,
      bannerMat,
      this._stands.length,
    )
    const placeAdverts = (
      mesh: THREE.InstancedMesh,
      up: number,
      lateral: number,
    ): void => {
      this._stands!.forEach((st, i) => {
        this._faceTrack(st.sm, st.side, _q)
        _v.copy(st.p)
          .addScaledVector(UP, up)
          .addScaledVector(st.sm.right, -st.side * lateral)
        _m.compose(_v, _q, _one)
        mesh.setMatrixAt(i, _m)
      })
      mesh.instanceMatrix.needsUpdate = true
      group.add(mesh)
    }
    placeAdverts(banners, roofY, 1.4)

    const frontGeo = new THREE.PlaneGeometry(GRANDSTAND_WIDTH, 1.02)
    const frontMat = boardMaterial(
      'env/standFront',
      'env/boardStandFront',
      boardOptions['env/boardStandFront'],
      advertSurface,
    )
    const fronts = new THREE.InstancedMesh(
      frontGeo,
      frontMat,
      this._stands.length,
    )
    placeAdverts(fronts, 2.72, 0.43)

    const screenGeo = assets.geometry('env/bigscreen', grandstandScreenGeometry)
    const screenMat = assets.material(
      'env/bigscreenMat',
      grandstandScreenMaterial,
    )
    const panelMat = assets.material('env/bigscreenPanel', () => {
      const tex = screenFeedTexture()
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
    const timingMat = assets.material('env/bigscreenTiming', () => {
      const tex = timingBoardTexture()
      return new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.52,
        roughness: 0.38,
        metalness: 0.0,
        envMapIntensity: 0.25,
      })
    })
    const screenSpots = [this._stands[11], this._stands[24]].filter(Boolean)
    const screenRadius = 7.5 // Covers the frame, panel and support legs in XZ.
    const c = this.circuit
    for (const [si, st] of screenSpots.entries()) {
      let placed = false
      // Place the big screen across the track facing the grandstand so it
      // never blocks the spectators' sightline from the seating bowl.
      for (let dist = c.halfWidth + 22; dist <= c.halfWidth + 46; dist += 4) {
        _v.copy(st.sm.position).addScaledVector(st.sm.right, -st.side * dist)
        if (this._inStructure(_v.x, _v.z, screenRadius)) continue
        if (this._sampleField(_v.x, _v.z).d < c.halfWidth + screenRadius + 2)
          continue
        placed = true
        break
      }
      if (!placed) continue
      const q = this._faceTrack(st.sm, -st.side, new THREE.Quaternion())
      _v.y = this.terrainHeightAt(_v.x, _v.z) + 6.4
      const frame = new THREE.Mesh(screenGeo, screenMat)
      frame.position.copy(_v)
      frame.quaternion.copy(q)
      frame.castShadow = true
      frame.name = 'BigScreen'
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(12.6, 7.6),
        si % 2 === 1 ? timingMat : panelMat,
      )
      panel.position
        .copy(_v)
        .addScaledVector(_v2.copy(st.sm.right).multiplyScalar(st.side), 0.38)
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
    const attendance = makeRng(hashSeed('rain-attendance'))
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
            dryOnly: attendance() < 0.6,
            scale: standing ? 1.24 + rng() * 0.12 : 0.94 + rng() * 0.1,
            lit: 1.14 - 0.48 * Math.pow(rowT, 0.72),
          })
        }
      }
    }

    const looks = makeRng(hashSeed('trackside-looks'))
    const tracksidePoses = [0, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13]
    const tracksideKits = [
      0xd93829, 0x2c5aa0, 0x2f7d4a, 0xe8b923, 0x6b4c9a, 0xd8dade, 0x4b5563,
      0xc2652a, 0x3b6e8c, 0x8f3a4a,
    ]
    const perZone = this.detail === 'low' ? 10 : 20
    const vergeFlags: FlagPlacement[] = []
    for (const f of [0.09, 0.19, 0.24, 0.35, 0.44, 0.52, 0.6, 0.7, 0.78, 0.9]) {
      const s0 = f * c.length
      for (let k = 0; k < perZone; k++) {
        const s = c.wrapS(s0 + (rng() - 0.5) * 160)
        const i = c.sampleIndex(s)
        const sm = c.samples[i]
        const side =
          Math.abs(sm.curvature) > 0.001 ? -Math.sign(sm.curvature) : 1
        if (this.corr.skip[this._ci(i, side)]) continue
        const lat =
          side * (this.corr.barrier[this._ci(i, side)] + 2.6 + rng() * 9)
        _v.copy(sm.position).addScaledVector(sm.right, lat)
        _v.addScaledVector(sm.tangent, (rng() - 0.5) * c.step)
        if (!this.isSiteClear(_v.x, _v.z, 1.5, 0.25)) continue
        _v.y = this.terrainHeightAt(_v.x, _v.z) + 0.01
        const q = this._faceTrack(sm, side, new THREE.Quaternion())
        const pose = tracksidePoses[Math.floor(rng() * tracksidePoses.length)]
        const kit = tracksideKits[Math.floor(rng() * tracksideKits.length)]
        const style = Math.floor(looks() * FIGURE_STYLES.length)
        const dryOnly = attendance() < 0.6
        this._person(
          _v,
          q,
          kit,
          pose,
          (rng() - 0.5) * 0.65,
          1,
          0,
          style,
          dryOnly,
        )
        if (rng() < 0.08)
          vergeFlags.push({ p: _v.clone(), q, cell: k % 4, dryOnly })
      }
    }

    for (const dryOnly of [false, true]) {
      const parent = dryOnly ? this.dryWeatherSpectators : group
      const batch = seats.filter((seat) => seat.dryOnly === dryOnly)
      if (!batch.length) continue
      // adult with a raised head is ~1.30 m of visible card.
      const geo = new THREE.PlaneGeometry(0.8, 1.3)
      geo.translate(0, 0.6, 0)
      const cells = new Float32Array(batch.length * 2)
      const tints = new Float32Array(batch.length * 3)
      const phase = new Float32Array(batch.length)
      const uTime = { value: 0 }
      this.animated.push(uTime)
      const inst = new THREE.InstancedMesh(
        geo,
        spriteMaterial(
          assets.texture('env/crowd', () => crowd.create({})),
          uTime,
          0.72,
        ),
        batch.length,
      )
      for (let i = 0; i < batch.length; i++) {
        const s = batch[i]
        const sc = s.scale ?? 1
        _m.compose(s.p, s.q, _v.set(sc, sc, sc))
        inst.setMatrixAt(i, _m)
        const cell = Math.floor(rng() * CROWD_COLS * CROWD_ROWS)
        cells[i * 2] = (cell % CROWD_COLS) / CROWD_COLS
        cells[i * 2 + 1] = Math.floor(cell / CROWD_COLS) / CROWD_ROWS
        // The tint only stops 60 atlas cells reading as one colour; the palette stays
        // muted rather than pure spectrum.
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
      parent.add(inst)
    }

    const flagged = [...seats.filter((s) => s.flag), ...vergeFlags]
    for (const dryOnly of [false, true]) {
      const parent = dryOnly ? this.dryWeatherSpectators : group
      const batch = flagged.filter((flag) => flag.dryOnly === dryOnly)
      if (batch.length)
        parent.add(this._flagField(batch, 0.62, 0.4, 0.31, 1.52, 4))
    }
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
    style = CREW_STYLES[this._people.length % CREW_STYLES.length],
    dryOnly = false,
  ): void {
    this._people.push({
      style,
      p: p.clone(),
      q,
      kit,
      pose,
      yaw,
      scale,
      fill,
      dryOnly,
    })
  },
  _buildPeople(this: Environment): THREE.Group {
    const group = new THREE.Group()
    group.name = 'People'
    const mat = assets.material('env/figureMat', figureMaterial)
    const rng = makeRng(hashSeed('people'))
    const groups = new Map<string, PersonPlacement[]>()
    for (const person of this._people) {
      const key = `${person.pose}-${person.style}-${person.dryOnly}`
      const list = groups.get(key)
      if (list) list.push(person)
      else groups.set(key, [person])
    }
    for (const list of groups.values()) {
      const { pose, style, dryOnly } = list[0]
      const geo = assets
        .geometry(`env/figure-${pose}-${style}`, () =>
          figureGeometry(pose, false, 'low', style),
        )
        .clone()
      const inst = new THREE.InstancedMesh(geo, mat, list.length)
      inst.castShadow = true
      inst.receiveShadow = true
      inst.name = `People-${pose}-${style}`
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
        const look = FIGURE_STYLES[style]
        _col.setHex('tint' in look ? look.tint : f.kit, THREE.SRGBColorSpace)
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
      const parent = dryOnly ? this.dryWeatherSpectators : group
      parent.add(inst)
    }
    return group
  },
}
