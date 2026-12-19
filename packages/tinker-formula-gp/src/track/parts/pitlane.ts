/**
 * The pit lane, the gantries over the start line and the start lights.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  garageShellGeometry,
  garageMaterial,
} from 'tinker-share/models/environments/pitlane/garageShell'
import {
  garageInteriorGeometry,
  garageInteriorMaterial,
} from 'tinker-share/models/environments/pitlane/garageInterior'
import {
  garageFitoutGeometry,
  garageFitoutMaterial,
} from 'tinker-share/models/environments/pitlane/garageFitout'
import {
  pitWallGeometry,
  pitWallMaterial,
} from 'tinker-share/models/environments/pitlane/pitWall'
import { pitStackGeometry } from 'tinker-share/models/environments/pitlane/pitStack'
import { trolleyGeometry } from 'tinker-share/models/environments/pitlane/trolley'
import {
  tyreBlanketGeometry,
  pitBlanketMaterial,
} from 'tinker-share/models/environments/pitlane/tyreBlanket'
import { wheelGunGeometry } from 'tinker-share/models/environments/pitlane/wheelGun'
import { pitKitMaterial } from 'tinker-share/models/environments/pitlane/share/materials'
import { GARAGE } from 'tinker-share/models/environments/pitlane/share/garage'
import {
  startGantryGeometry,
  startGantryMaterial,
} from 'tinker-share/models/environments/trackside/startGantry'
import {
  startLightBarGeometry,
  startLightBarMaterial,
} from 'tinker-share/models/environments/trackside/startLightBar'
import {
  startLightGeometry,
  startLightMaterial,
} from 'tinker-share/models/environments/trackside/startLight'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import {
  mapsToMaterial,
  setRepeat,
  cloneMaps,
} from 'tinker-share/textures/share/surface'

import { TEAMS } from '../../car/teams'
import {
  type EnvironmentCircuitSample,
  UP,
  _col,
  _fa,
  _fb,
  _m,
  _m2,
  _one,
  _q,
  _qb,
  _v,
  _v2,
  _v3,
} from '../environment/common'

import { GARAGE_SIGN_ROWS, garageSignTexture } from '../environment/garage'
import { breakTiling } from 'tinker-share/shaders/surfaces/breakTiling'
import {
  DISPLAY,
  boardMaterial,
  canvasTexture,
  fitFont,
} from '../environment/textures'
import type { Environment } from '../environment'
export const pitlanePart = {
  _buildPitLane(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'PitLane'
    const hw = c.halfWidth

    const sStart = c.wrapS(-420)
    const laneLength = 640
    const steps = Math.ceil(laneLength / 5)
    const inner = -(hw + 3.4),
      outer = -(hw + 21.0)
    const pitY = (sm: EnvironmentCircuitSample, lat: number): number =>
      this._edgeY(sm, -(hw + 2.4)) + 0.03 - 0.012 * (Math.abs(lat) - (hw + 3.4))

    const cols = [outer, outer + 6, inner - 5.5, inner]
    const pos: number[] = [],
      uv: number[] = [],
      col: number[] = [],
      idx: number[] = []
    for (let i = 0; i <= steps; i++) {
      const s = sStart + (i / steps) * laneLength
      const sm = c.sampleAt(s)
      for (let k = 0; k < cols.length; k++) {
        const lat = cols[k]
        _v.copy(sm.position).addScaledVector(sm.right, lat)
        _v.y = pitY(sm, lat)
        pos.push(_v.x, _v.y, _v.z)
        uv.push(lat / 4, ((i / steps) * laneLength) / 4)
        // The garage apron was 1.16 on an 0xb0b4b8 base, which measured 0.205
        const apron = k <= 1 ? 1.0 : 0.88
        col.push(apron, apron, apron * 1.01)
      }
    }
    for (let i = 0; i < steps; i++) {
      for (let k = 0; k < cols.length - 1; k++) {
        const a = i * cols.length + k,
          bb = a + 1,
          d = a + cols.length,
          e = d + 1
        idx.push(a, bb, d, bb, e, d)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    g.computeVertexNormals()

    const maps = assets.get('env/pitMaps', () =>
      setRepeat(cloneMaps(asphalt.create({ wear: 0.2, key: 'pit' })), 1, 1),
    )
    const laneMat = assets.material('env/pitlane', () =>
      breakTiling.apply(
        new THREE.MeshStandardMaterial({
          ...mapsToMaterial(maps),
          vertexColors: true,
          color: 0xb0b4b8,
          roughness: 1,
          metalness: 0,
          envMapIntensity: 0.5,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }),
        0.31,
        0.06,
        0.3,
      ),
    )
    const lane = new THREE.Mesh(g, laneMat)
    lane.name = 'PitSurface'
    lane.receiveShadow = true
    group.add(lane)

    const nBoxes = 10 // The garage row straddles the start/finish line, so it is in shot from the grid and the pit straight.
    const boxS = (i: number): number => sStart + 296 + i * 17

    {
      const lineMat = assets.material(
        'env/pitline',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xeeeee8,
            roughness: 0.6,
            metalness: 0,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3,
          }),
      )
      const lp: number[] = [],
        li: number[] = []
      let lb = 0
      for (const lat0 of [inner - 0.35, inner - 9.0]) {
        for (let i = 0; i <= steps; i++) {
          const s = sStart + (i / steps) * laneLength
          const sm = c.sampleAt(s)
          for (const lat of [lat0 - 0.12, lat0 + 0.12]) {
            _v.copy(sm.position).addScaledVector(sm.right, lat)
            _v.y = pitY(sm, lat) + 0.012
            lp.push(_v.x, _v.y, _v.z)
          }
        }
        for (let i = 0; i < steps; i++) {
          const a = lb + i * 2,
            bb = a + 1,
            d = a + 2,
            e = a + 3
          li.push(a, bb, d, bb, e, d)
        }
        lb += (steps + 1) * 2
      }
      const lg = new THREE.BufferGeometry()
      lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3))
      lg.setIndex(li)
      lg.computeVertexNormals()
      group.add(new THREE.Mesh(lg, lineMat))
    }

    /**
     * PIT BOXES. These were a 0.88-alpha plane of flat 0xecece6 — a solid,
     * untextured, near-white rectangle, and measured off `r3-world-grid.png` the
     * brightest thing in the entire frame. Ten sheets of paper laid on the
     * tarmac.
     *
     * A real pit box is a *worn* painted outline, not a filled slab: two thick
     * side lines and a stop line, the box number and team name stencilled
     * inside it. So the box is now an ALPHA-MAPPED decal — the tarmac shows
     * through the middle — with the paint itself at ~0.55 linear rather than 1.0.
     */
    const BOX_ROWS = 10
    const boxMat = assets.material('env/pitbox', () => {
      const tex = canvasTexture(
        'env/pitboxTex',
        512,
        256 * BOX_ROWS,
        (ctx, w, h) => {
          const RH = h / BOX_ROWS
          const rng = makeRng(hashSeed('pitbox'))
          for (let i = 0; i < BOX_ROWS; i++) {
            const t = TEAMS[i % TEAMS.length]
            const y0 = i * RH
            ctx.save()
            ctx.beginPath()
            ctx.rect(0, y0, w, RH)
            ctx.clip()
            ctx.translate(0, y0)
            ctx.fillStyle = 'rgba(196,198,192,0.20)'
            ctx.fillRect(w * 0.06, RH * 0.05, w * 0.88, RH * 0.9)
            const paint = '#c3c2ba'
            ctx.fillStyle = paint
            const lw = w * 0.055
            ctx.fillRect(w * 0.055, RH * 0.04, lw, RH * 0.92) // left line
            ctx.fillRect(w * 0.89, RH * 0.04, lw, RH * 0.92) // right line
            ctx.fillRect(w * 0.055, RH * 0.86, w * 0.89, RH * 0.1) // stop line
            ctx.fillStyle = t.primary
            ctx.globalAlpha = 0.62
            ctx.fillRect(w * 0.11, RH * 0.08, w * 0.78, RH * 0.055)
            ctx.globalAlpha = 1
            ctx.fillStyle = 'rgba(206,206,198,0.88)'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.save()
            ctx.translate(w * 0.5, RH * 0.3)
            fitFont(ctx, t.name.toUpperCase(), w * 0.7, 800, RH * 0.115, 0.1)
            ctx.fillText(t.name.toUpperCase(), 0, 0)
            ctx.letterSpacing = '0px'
            ctx.restore()
            ctx.fillStyle = 'rgba(200,200,192,0.72)'
            ctx.font = `800 ${RH * 0.3}px ${DISPLAY}`
            ctx.fillText(String(i + 1), w * 0.5, RH * 0.52)
            ctx.globalCompositeOperation = 'destination-out'
            for (let k = 0; k < 260; k++) {
              ctx.globalAlpha = 0.05 + rng() * 0.45
              ctx.beginPath()
              ctx.arc(rng() * w, rng() * RH, 2 + rng() * 13, 0, Math.PI * 2)
              ctx.fill()
            }
            ctx.globalAlpha = 1
            ctx.globalCompositeOperation = 'source-over'
            ctx.restore()
          }
        },
        { wrapS: THREE.ClampToEdgeWrapping },
      )
      return new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.02,
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0,
        depthWrite: false,
        envMapIntensity: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    })
    const bp: number[] = [],
      buv: number[] = [],
      bidx: number[] = []
    for (let i = 0; i < nBoxes; i++) {
      const lat = inner - 4.8
      const v0 = 1 - (i + 1) / BOX_ROWS,
        v1 = 1 - i / BOX_ROWS
      const b = bp.length / 3
      for (const [dS, vv] of [
        [-3.7, v0],
        [3.7, v1],
      ]) {
        const smj = c.sampleAt(boxS(i) + dS)
        for (const [dL, uu] of [
          [-1.8, 0],
          [1.8, 1],
        ]) {
          _v.copy(smj.position).addScaledVector(smj.right, lat + dL)
          _v.y = pitY(smj, lat + dL) + 0.02
          bp.push(_v.x, _v.y, _v.z)
          buv.push(uu, vv)
        }
      }
      bidx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2)
    }
    const bg = new THREE.BufferGeometry()
    bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3))
    bg.setAttribute('uv', new THREE.Float32BufferAttribute(buv, 2))
    bg.setIndex(bidx)
    bg.computeVertexNormals()
    const boxes = new THREE.Mesh(bg, boxMat)
    boxes.name = 'PitBoxes'
    group.add(boxes)

    // ---------------------------------------------------------------------
    // ---------------------------------------------------------------------
    const garageGeo = assets.geometry('env/garageShell', garageShellGeometry)
    /**
     * APRON BOUNCE. The pit building faces the racing surface, which on the
     * morning `grid` shot means it faces AWAY from a 22-degree sun: the facade
     * gets no direct light at all and rendered at sRGB 3,14,31 — black. The IBL
     * is a PMREM of the SKY, so it knows nothing about the sunlit ground.
     * Measured: irradiance on the wall from a 0.2-albedo apron under this sun is
     * ~0.25, giving ~0.015 of wall radiance.
     *
     * This emissive term stands in for that one missing bounce. Calibrated by
     * measurement: 0.185 puts the shaded facade at sRGB 55-60, against 3 before
     * and 97 for the strip-lit interior behind the opening.
     */
    const garageMat = assets.material('env/garage', garageMaterial)
    const garages = new THREE.InstancedMesh(garageGeo, garageMat, nBoxes)
    garages.name = 'Garages'
    garages.castShadow = garages.receiveShadow = true

    const interiorGeo = assets.geometry(
      'env/garageInterior',
      garageInteriorGeometry,
    )
    const interiorMat = assets.material(
      'env/garageInteriorMat',
      garageInteriorMaterial,
    )
    const interiors = new THREE.InstancedMesh(interiorGeo, interiorMat, nBoxes)
    interiors.name = 'GarageInteriors'
    interiors.receiveShadow = true

    const fitGeo = assets.geometry('env/garageFitout', garageFitoutGeometry)
    /**
     * INTERIOR FILL. `emissive` in three is a flat per-material constant, which
     * is why the previous attempt had to be set so low that it did nothing: one
     * value has to serve both a white car cover and a black tyre. Multiply it by
     * the surface's own albedo instead and it behaves like a room light — the
     * cover comes up to sRGB ~120, the tyres stay at ~35, and the strip lights
     * (`aMask`, 2.4x) are the brightest thing in the bay by a factor of four.
     */
    const fitMat = assets.material('env/garageFitout', garageFitoutMaterial)
    const fitouts = new THREE.InstancedMesh(fitGeo, fitMat, nBoxes)
    fitouts.name = 'GarageFitout'
    fitouts.receiveShadow = true

    // carries its team's wordmark instead of a pastel swatch.
    const signMat = assets.material(
      'env/garageSign',
      () =>
        new THREE.MeshStandardMaterial({
          map: garageSignTexture(),
          roughness: 0.46,
          metalness: 0.03,
          envMapIntensity: 0.9,
          side: THREE.FrontSide,
        }),
    )
    const sp: number[] = [],
      suv: number[] = [],
      sidx: number[] = []

    for (let i = 0; i < nBoxes; i++) {
      const sm = c.sampleAt(boxS(i))
      const lat = outer - 0.6
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      _v.y = pitY(sm, lat)
      this._alongTrack(sm, _q)
      _m.compose(_v, _q, _one)
      garages.setMatrixAt(i, _m)
      interiors.setMatrixAt(i, _m)
      fitouts.setMatrixAt(i, _m)

      const b = sp.length / 3
      const v0 = 1 - (i + 1) / GARAGE_SIGN_ROWS,
        v1 = 1 - i / GARAGE_SIGN_ROWS
      const yb = _v.y + GARAGE.eaves + 0.2,
        yt = _v.y + GARAGE.eaves + 1.46
      for (const [ex, u] of [
        [-GARAGE.width / 2, 0],
        [GARAGE.width / 2, 1],
      ]) {
        _v2
          .copy(_v)
          .addScaledVector(sm.tangent, ex)
          .addScaledVector(sm.right, 0.28)
        sp.push(_v2.x, yb, _v2.z, _v2.x, yt, _v2.z)
        suv.push(u, v0, u, v1)
      }
      sidx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3)

      const team = TEAMS[i % TEAMS.length]
      const kit = _col.set(team.secondary).getHex()
      const rngG = makeRng(hashSeed(`garage-${i}`))
      const place = (
        dS: number,
        dLat: number,
        pose: number,
        fill = 0,
      ): void => {
        const smj = c.sampleAt(boxS(i) + dS)
        _v3.copy(smj.position).addScaledVector(smj.right, dLat)
        _v3.y = pitY(smj, dLat) + (fill > 0 ? 0.18 : 0.02)
        this._person(
          _v3,
          this._faceTrack(smj, -1, new THREE.Quaternion()),
          rngG() < 0.3 ? kit : _col.set(team.primary).getHex(),
          pose,
          (rngG() - 0.5) * 2.4,
          1,
          fill,
        )
      }
      const BAG = [1, 1, 5, 5, 0, 4, 6, 7, 8, 3]
      const pick = () => BAG[Math.floor(rngG() * BAG.length)]
      for (let j = 0; j < 3; j++) {
        place(
          (j - 1) * 3.4 + (rngG() - 0.5) * 2,
          outer - 3.0 - rngG() * 3.4,
          [0, 4, 6, 8, 3][Math.floor(rngG() * 5)],
          0.19,
        )
      }
      for (const dS of [-2.6, 2.6, -2.6, 2.6]) {
        place(
          dS + (rngG() - 0.5) * 1.5,
          (rngG() < 0.5 ? inner - 3.2 : inner - 6.6) + (rngG() - 0.5) * 1.4,
          pick(),
        )
      }
      place(
        0.4 + (rngG() - 0.5) * 1.6,
        inner - 8.6 + (rngG() - 0.5) * 1.2,
        rngG() < 0.55 ? 2 : 7,
      )
      place(
        -7.0 + (rngG() - 0.5) * 2.4,
        outer + 4.2 + (rngG() - 0.5) * 2.0,
        pick(),
      )
      place(
        7.4 + (rngG() - 0.5) * 2.4,
        outer + 5.4 + (rngG() - 0.5) * 2.0,
        pick(),
      )
      if (rngG() < 0.6)
        place((rngG() - 0.5) * 12, outer + 2.0 + rngG() * 3.0, pick())
    }
    garages.instanceMatrix.needsUpdate = true
    interiors.instanceMatrix.needsUpdate = true
    fitouts.instanceMatrix.needsUpdate = true
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3))
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(suv, 2))
    sg.setIndex(sidx)
    sg.computeVertexNormals()
    const signs = new THREE.Mesh(sg, signMat)
    signs.name = 'GarageSigns'
    group.add(garages, interiors, fitouts, signs)

    const wallGeo = assets.geometry('env/pitwall', pitWallGeometry)
    const wallMat = assets.material('env/pitwall', pitWallMaterial)
    const wallCount = Math.floor(laneLength / 6.1)
    const wall = new THREE.InstancedMesh(wallGeo, wallMat, wallCount)
    // instanced quad can only show the WHOLE texture, so every segment wore all
    const PW_PANELS = 8
    const pwAdMat = boardMaterial('env/pitwallAd', 'env/boardPitwall', {
      panels: PW_PANELS,
      aspect: 6.1 / 0.95,
      seed: 41,
      height: 176,
    })
    const apos: number[] = [],
      auv: number[] = [],
      aidx: number[] = []
    wall.castShadow = wall.receiveShadow = true
    for (let i = 0; i < wallCount; i++) {
      const sm = c.sampleAt(sStart + i * 6.1)
      const lat = -(hw + 1.6)
      _v.copy(sm.position).addScaledVector(sm.right, lat)
      _v.y = this._edgeY(sm, lat)
      this._alongTrack(sm, _q)
      _m.compose(_v, _q, _one)
      wall.setMatrixAt(i, _m)

      const smB = c.sampleAt(sStart + (i + 1) * 6.1)
      const u0 = (i % PW_PANELS) / PW_PANELS,
        u1 = u0 + 1 / PW_PANELS
      const b = apos.length / 3
      for (const [smj, u] of [
        [sm, u0],
        [smB, u1],
      ] as [EnvironmentCircuitSample, number][]) {
        _v2.copy(smj.position).addScaledVector(smj.right, lat + 0.24)
        const y = this._edgeY(smj, lat)
        apos.push(_v2.x, y + 0.08, _v2.z, _v2.x, y + 1.03, _v2.z)
        auv.push(u, 0, u, 1)
      }
      // Normal must face the racing surface (+right); winding follows.
      aidx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3)
    }
    wall.instanceMatrix.needsUpdate = true
    const pwG = new THREE.BufferGeometry()
    pwG.setAttribute('position', new THREE.Float32BufferAttribute(apos, 3))
    pwG.setAttribute('uv', new THREE.Float32BufferAttribute(auv, 2))
    pwG.setIndex(aidx)
    pwG.computeVertexNormals()
    group.add(wall, new THREE.Mesh(pwG, pwAdMat))

    const stackGeo = assets.geometry('env/pitstack', pitStackGeometry)
    const trolleyGeo = assets.geometry('env/trolley', trolleyGeometry)
    const kitMat = assets.material('env/pitkit', pitKitMaterial)
    const blanketMat = assets.material('env/pitblanket', pitBlanketMaterial)

    const blanketGeo = assets.geometry('env/tyreblanket', tyreBlanketGeometry)
    const gunGeo = assets.geometry('env/wheelgun', wheelGunGeometry)

    const stackM: THREE.Matrix4[] = [],
      trolleyM: THREE.Matrix4[] = [],
      blanketM: THREE.Matrix4[] = [],
      gunM: THREE.Matrix4[] = []
    const rng = this.rng
    for (let i = 0; i < nBoxes; i++) {
      const s = boxS(i)
      for (let j = 0; j < 3; j++) {
        const smj = c.sampleAt(s + (j - 1) * 2.3 + (rng() - 0.5) * 0.5)
        const lat = inner - 7.7 - rng() * 0.5
        _v.copy(smj.position).addScaledVector(smj.right, lat)
        _v.y = pitY(smj, lat) + 0.02
        this._alongTrack(smj, _q)
        _q.multiply(_qb.setFromAxisAngle(UP, (rng() - 0.5) * 0.26))
        _m.compose(_v, _q, _one)
        blanketM.push(_m.clone())
      }
      for (const [dS, dL] of [
        [-1.7, -1.5],
        [-1.7, 1.5],
        [1.9, -1.5],
        [1.9, 1.5],
      ]) {
        const smj = c.sampleAt(s + dS + (rng() - 0.5) * 0.6)
        const lat = inner - 4.8 + dL + (rng() - 0.5) * 0.5
        _v.copy(smj.position).addScaledVector(smj.right, lat)
        _v.y = pitY(smj, lat) + 0.02
        this._alongTrack(smj, _q)
        _q.multiply(_qb.setFromAxisAngle(UP, (rng() - 0.5) * 1.9))
        _m.compose(_v, _q, _one)
        gunM.push(_m.clone())
      }
      for (let j = 0; j < 6; j++) {
        const inBay = j >= 4
        const smj = c.sampleAt(
          s + (inBay ? (j === 4 ? -5.6 : 5.6) : j < 2 ? -5.2 : 5.2),
        )
        const lat = inBay ? outer - 6.4 : outer + 3.4 + (j % 2) * 1.05
        _v.copy(smj.position).addScaledVector(smj.right, lat)
        _v.y = pitY(smj, lat) + 0.02
        this._alongTrack(smj, _q)
        _m.compose(_v, _q, _one)
        stackM.push(_m.clone())
      }
      for (let j = 0; j < 2; j++) {
        const smj = c.sampleAt(s + (j ? 7.2 : -7.2))
        const lat = outer + 6.0
        _v.copy(smj.position).addScaledVector(smj.right, lat)
        _v.y = pitY(smj, lat) + 0.02
        this._alongTrack(smj, _q)
        _q.multiply(_qb.setFromAxisAngle(UP, (rng() - 0.5) * 0.5))
        _m.compose(_v, _q, _one)
        trolleyM.push(_m.clone())
      }
    }
    const stacks = new THREE.InstancedMesh(stackGeo, kitMat, stackM.length)
    stacks.castShadow = stacks.receiveShadow = true
    stackM.forEach((m, i) => stacks.setMatrixAt(i, m))
    stacks.instanceMatrix.needsUpdate = true
    const trolleys = new THREE.InstancedMesh(
      trolleyGeo,
      kitMat,
      trolleyM.length,
    )
    trolleys.castShadow = trolleys.receiveShadow = true
    trolleyM.forEach((m, i) => trolleys.setMatrixAt(i, m))
    trolleys.instanceMatrix.needsUpdate = true
    group.add(stacks, trolleys)
    const blankets = new THREE.InstancedMesh(
      blanketGeo,
      blanketMat,
      blanketM.length,
    )
    blankets.castShadow = blankets.receiveShadow = true
    const bc = new Float32Array(blanketM.length * 3)
    const bRng = makeRng(hashSeed('pit-blankets'))
    const COMPOUND = [0xc0392b, 0xd8c33a, 0xdadde0]
    blanketM.forEach((m, i) => {
      blankets.setMatrixAt(i, m)
      _col.setHex(
        COMPOUND[Math.floor(bRng() * COMPOUND.length)],
        THREE.SRGBColorSpace,
      )
      bc[i * 3] = _col.r
      bc[i * 3 + 1] = _col.g
      bc[i * 3 + 2] = _col.b
    })
    blankets.instanceMatrix.needsUpdate = true
    blankets.geometry.setAttribute(
      'aBlanket',
      new THREE.InstancedBufferAttribute(bc, 3),
    )
    const guns = new THREE.InstancedMesh(gunGeo, kitMat, gunM.length)
    guns.castShadow = guns.receiveShadow = true
    gunM.forEach((m, i) => guns.setMatrixAt(i, m))
    guns.instanceMatrix.needsUpdate = true
    group.add(blankets, guns)
    return group
  },
  _buildGantries(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'Gantries'
    const span = c.halfWidth * 2 + 22

    const gantryGeo = assets.geometry(`env/gantry-${span}`, () =>
      startGantryGeometry(span),
    )
    const gantryMat = assets.material('env/gantryMat', startGantryMaterial)
    const bannerW = span - 5,
      bannerH = 2.1
    const bannerMat = boardMaterial(
      'env/gantryBanner',
      'env/boardGantry',
      { panels: 8, aspect: bannerW / 8 / bannerH, seed: 88, height: 176 },
      { roughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.9 },
    )
    const bannerGeo = new THREE.PlaneGeometry(bannerW, bannerH)

    const place = (
      s: number,
    ): {
      sm: EnvironmentCircuitSample
      q: THREE.Quaternion
      base: THREE.Vector3
    } => {
      const sm = c.sampleAt(s)
      const q = new THREE.Quaternion().setFromRotationMatrix(
        _m2.makeBasis(_fa.copy(sm.right), UP, _fb.copy(sm.tangent).negate()),
      )
      const base = sm.position.clone()
      base.y = this._edgeY(sm, 0) - 0.06
      const m = new THREE.Mesh(gantryGeo, gantryMat)
      m.position.copy(base)
      m.quaternion.copy(q)
      m.castShadow = true
      group.add(m)
      const b = new THREE.Mesh(bannerGeo, bannerMat)
      b.position.copy(base).addScaledVector(UP, 11.3)
      b.quaternion.copy(q)
      group.add(b)
      return { sm, q, base }
    }

    const sf = place(0)
    for (const z of c.drsZones) place(z.startS)

    const barGeo = assets.geometry('env/lightbar', startLightBarGeometry)
    const barMat = assets.material('env/lightbarMat', startLightBarMaterial)
    const bar = new THREE.Mesh(barGeo, barMat)
    bar.position.copy(sf.base).addScaledVector(UP, 8.2)
    bar.quaternion.copy(sf.q)
    group.add(bar)

    const lightGeo = assets.geometry('env/startlight', startLightGeometry)
    // three folds `instanceColor` into `vColor`, and `vColor` only multiplies
    // `diffuseColor` — `totalEmissiveRadiance` never sees it. So `setStartLights`
    const lightMat = assets.material('env/startlight', startLightMaterial)
    const lights = new THREE.InstancedMesh(lightGeo, lightMat, 10)
    lights.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(30),
      3,
    )
    for (let i = 0; i < 10; i++) {
      _v.copy(sf.base)
        .addScaledVector(sf.sm.right, ((i % 5) - 2) * 1.8)
        .addScaledVector(UP, 8.2 + (i < 5 ? 0.44 : -0.44))
      _m.compose(_v, sf.q, _one)
      lights.setMatrixAt(i, _m)
    }
    lights.instanceMatrix.needsUpdate = true
    group.add(lights)
    this.startLights = lights
    this.setStartLights(2)
    return group
  },
  setStartLights(this: Environment, n: number): void {
    const inst = this.startLights
    if (!inst || !inst.instanceColor) return
    for (let i = 0; i < 10; i++) {
      const on = i % 5 < n
      _col.setRGB(on ? 1 : 0.055, on ? 0.09 : 0.014, on ? 0.05 : 0.014)
      inst.setColorAt(i, _col)
    }
    inst.instanceColor.needsUpdate = true
  },
}
