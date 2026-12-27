import { BOX_ROWS, pitBoxTexture } from '../environment/staticTextures'
import { boardOptions } from '../../textures/boardOptions'
/** Pit lane, start-line gantries and start lights. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  GARAGE,
  createGarageInstances,
} from 'tinker-share/models/environments/pitlane/garage'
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
import { pitKitMaterial } from 'tinker-share/models/environments/pitlane/share/materials'
import {
  gantryFooting,
  gantryFootingX,
  startGantry,
} from 'tinker-share/models/environments/trackside/startGantry'
import {
  bridgeFooting,
  bridgeFootingX,
  sponsorBridge,
} from 'tinker-share/models/environments/trackside/sponsorBridge'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { trackAsphalt } from '../../textures/surfaceOptions'
import { makeRng, hashSeed } from 'tinker-share/lib/textures/noise'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'

import { TEAMS } from '../../../car/teams'
import {
  type EnvironmentCircuitSample,
  instancedMesh,
  _col,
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
import { UP } from '../../../circuit/layout'
import { appendGridIndices, ribbonGeometry, stripGeometry } from '../geometry'
import { tiledMaps } from '../materials'

import { GARAGE_SIGN_ROWS, garageSignTexture } from '../environment/garage'
import { breakTiling } from 'tinker-share/shaders/surfaces/breakTiling'
import { boardMaterial } from '../environment/textures'
import type { Environment } from '../environment'
import { Foundations } from './foundations'

export const pitStart = -420
export const laneLength = 640

export function pitSurfaceY(
  env: Environment,
  sm: EnvironmentCircuitSample,
  lat: number,
) {
  const hw = env.circuit.halfWidth
  return (
    env._edgeY(sm, -(hw + 2.4)) + 0.03 - 0.012 * (Math.abs(lat) - (hw + 3.4))
  )
}

export const pitlanePart = {
  _buildPitLane(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'PitLane'
    const hw = c.halfWidth

    const sStart = c.wrapS(pitStart)
    const steps = Math.ceil(laneLength / 5)
    const inner = -(hw + 3.4),
      outer = -(hw + 21.0)
    const pitY = (sm: EnvironmentCircuitSample, lat: number) =>
      pitSurfaceY(this, sm, lat)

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
        // Keep the apron at 1.0 on the 0xb0b4b8 base; a 1.16 tint reads too bright in the pit straight.
        const apron = k <= 1 ? 1.0 : 0.88
        col.push(apron, apron, apron * 1.01)
      }
    }
    appendGridIndices(idx, steps + 1, cols.length)
    const g = ribbonGeometry(pos, uv, col, idx)

    const maps = tiledMaps('env/pitMaps', () =>
      asphalt.create(trackAsphalt.pit),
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

    const nBoxes = 10 // ten boxes; the row straddles start/finish and is in shot from the grid and pit straight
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
        appendGridIndices(li, steps + 1, 2, lb)
        lb += (steps + 1) * 2
      }
      const lg = stripGeometry(lp, null, li)
      group.add(new THREE.Mesh(lg, lineMat))
    }

    /**
     * Pit boxes are worn painted outlines, not filled slabs: an alpha-mapped
     * decal with paint at ~0.55 linear rather than a flat near-white plane.
     */
    const boxMat = assets.material('env/pitbox', () => {
      const tex = pitBoxTexture()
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
    const bg = stripGeometry(bp, buv, bidx)
    const boxes = new THREE.Mesh(bg, boxMat)
    boxes.name = 'PitBoxes'
    group.add(boxes)

    const garageTransforms: THREE.Matrix4[] = []
    const foundations = new Foundations()
    const garagePad = {
      width: GARAGE.width,
      depth: GARAGE.depth + 0.6,
      z: (0.6 - GARAGE.depth) / 2,
    }
    const probe = new THREE.Vector3()

    // Each sign carries its team's wordmark instead of a pastel swatch.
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
      // Fixed garages must meet the pit apron even where its cut sits above
      // the surrounding terrain. Keep the slab level and extend it below grade.
      _q.setFromAxisAngle(UP, Math.atan2(sm.right.x, sm.right.z))
      let bottom = _v.y
      for (let i = 0; i <= 6; i++) {
        for (let j = 0; j <= 6; j++) {
          probe
            .set(
              (i / 6 - 0.5) * garagePad.width,
              0,
              0.6 - (j / 6) * garagePad.depth,
            )
            .applyQuaternion(_q)
            .add(_v)
          bottom = Math.min(bottom, this.terrainHeightAt(probe.x, probe.z))
        }
      }
      foundations.add(_v, _q, garagePad, bottom - 0.3)
      garageTransforms.push(new THREE.Matrix4().compose(_v, _q, _one))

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
      const BAG = [0, 4, 6, 7, 8, 3]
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
    const sg = stripGeometry(sp, suv, sidx)
    const signs = new THREE.Mesh(sg, signMat)
    signs.name = 'GarageSigns'
    foundations.attach(group)
    group.add(...createGarageInstances(garageTransforms), signs)

    const wallGeo = assets.geometry('env/pitwall', pitWallGeometry)
    const wallMat = assets.material('env/pitwall', pitWallMaterial)
    const wallModuleWidth = 6.1
    const wallCount = Math.floor(laneLength / wallModuleWidth)
    const wall = new THREE.InstancedMesh(wallGeo, wallMat, wallCount)
    // An instanced quad can only show the whole texture, so the ad panel is
    // sliced into 8 u ranges instead.
    const PW_PANELS = boardOptions['env/boardPitwall'].panels
    const pwAdMat = boardMaterial(
      'env/pitwallAd',
      'env/boardPitwall',
      boardOptions['env/boardPitwall'],
    )
    const apos: number[] = [],
      auv: number[] = [],
      aidx: number[] = []
    const wallStart = new THREE.Vector3()
    const wallEnd = new THREE.Vector3()
    const wallChord = new THREE.Vector3()
    const localZ = new THREE.Vector3(0, 0, 1)
    const lat = -(hw + 1.6)
    wall.name = 'PitWall'
    wall.castShadow = wall.receiveShadow = true
    for (let i = 0; i < wallCount; i++) {
      const sm = c.sampleAt(sStart + i * wallModuleWidth)
      const smB = c.sampleAt(sStart + (i + 1) * wallModuleWidth)
      wallStart.copy(sm.position).addScaledVector(sm.right, lat)
      wallEnd.copy(smB.position).addScaledVector(smB.right, lat)
      wallStart.y = this._edgeY(sm, lat)
      wallEnd.y = this._edgeY(smB, lat)
      wallChord.subVectors(wallEnd, wallStart)
      _q.setFromAxisAngle(UP, Math.atan2(-wallChord.z, wallChord.x))
      _q.multiply(
        _qb.setFromAxisAngle(
          localZ,
          Math.atan2(wallChord.y, Math.hypot(wallChord.x, wallChord.z)),
        ),
      )
      _v.copy(wallStart).lerp(wallEnd, 0.5)
      _m.compose(_v, _q, _v2.set(wallChord.length() / wallModuleWidth, 1, 1))
      wall.setMatrixAt(i, _m)
      this.barrierContacts.add(
        wallStart.x,
        wallStart.z,
        wallEnd.x,
        wallEnd.z,
        0.27,
      )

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
    const pwG = stripGeometry(apos, auv, aidx)
    group.add(wall, new THREE.Mesh(pwG, pwAdMat))

    const stackGeo = assets.geometry('env/pitstack', pitStackGeometry)
    const trolleyGeo = assets.geometry('env/trolley', trolleyGeometry)
    const kitMat = assets.material('env/pitkit', pitKitMaterial)
    const blanketMat = assets.material('env/pitblanket', pitBlanketMaterial)

    const blanketGeo = assets.geometry('env/tyreblanket', tyreBlanketGeometry)

    const stackM: THREE.Matrix4[] = [],
      trolleyM: THREE.Matrix4[] = [],
      blanketM: THREE.Matrix4[] = []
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
    const stacks = instancedMesh(stackGeo, kitMat, stackM, {
      castShadow: true,
      receiveShadow: true,
    })
    const trolleys = instancedMesh(trolleyGeo, kitMat, trolleyM, {
      castShadow: true,
      receiveShadow: true,
    })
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
    group.add(blankets)
    return group
  },
  _buildGantries(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'Gantries'
    const span = c.halfWidth * 2 + 22

    const bannerW = span - 5,
      bannerH = 2.1
    const bannerMat = boardMaterial(
      'env/gantryBanner',
      'env/boardGantry',
      boardOptions['env/boardGantry'],
      { roughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.9 },
    )
    const bannerGeo = assets.geometry(
      `env/gantryBanner-${span}`,
      () => new THREE.PlaneGeometry(bannerW, bannerH),
    )
    const place = (s: number, frameOnly: boolean) => {
      const sm = c.sampleAt(s)
      const y = this._edgeY(sm, 0) - 0.06
      const inPit = c.wrapS(sm.s - pitStart) < laneLength
      const gantry = startGantry.create({
        span,
        frameOnly,
        // Keep the beam level while embedding each footing in its own surface.
        footingY: (x) => {
          const ground =
            x < 0 && inPit ? pitSurfaceY(this, sm, x) : this._edgeY(sm, x)
          return ground - y - 0.15
        },
      })
      this.gantries.push(gantry)
      if (gantry.setLights) this.setStartLights = gantry.setLights
      const mount = gantry.root
      mount.position.copy(sm.position)
      mount.position.y = y
      mount.quaternion.setFromRotationMatrix(
        _m2.makeBasis(sm.right, UP, _fb.crossVectors(sm.right, UP)),
      )
      for (const side of [-1, 1]) {
        const x = gantryFootingX(span, side)
        const halfWidth = gantryFooting.width / 2
        const halfDepth = gantryFooting.depth / 2
        const corners = [
          [x - halfWidth, -halfDepth],
          [x + halfWidth, -halfDepth],
          [x + halfWidth, halfDepth],
          [x - halfWidth, halfDepth],
        ].map(([localX, localZ]) =>
          new THREE.Vector3(localX, 0, localZ)
            .applyQuaternion(mount.quaternion)
            .add(mount.position),
        )
        for (const [i, a] of corners.entries()) {
          const b = corners[(i + 1) % corners.length]
          this.barrierContacts.add(a.x, a.z, b.x, b.z)
        }
      }
      const banner = new THREE.Mesh(bannerGeo, bannerMat)
      banner.position.y = 11.3
      mount.add(banner)
      group.add(mount)
    }
    place(0, false)
    for (const zone of c.drsZones) place(zone.startS, true)

    // Over-track sponsor box-girder bridges inspired by f1-rain-race, placed clear of start/DRS gantries.
    const bridgeCount = Math.max(3, Math.min(5, Math.floor(c.length / 950)))
    const bridgeFractions: number[] = []
    for (let i = 0; i < bridgeCount; i++) {
      const s = c.wrapS(((i + 0.5) / bridgeCount) * c.length)
      const nearStart = Math.min(s, c.length - s) < 220
      const nearDrs = c.drsZones.some((z) => {
        const d = Math.abs(c.wrapS(s - z.startS))
        return Math.min(d, c.length - d) < 160
      })
      if (!nearStart && !nearDrs) bridgeFractions.push(s)
    }
    // Own material: front faces only, nudged toward the camera so the banner
    // never z-fights with the girder fascia at long range.
    const bridgeBannerMat = boardMaterial(
      'env/bridgeBanner',
      'env/boardGantry',
      boardOptions['env/boardGantry'],
      {
        roughness: 0.5,
        envMapIntensity: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
      },
    )
    const bridgeBannerGeo = assets.geometry(
      `env/sponsorBridgeBanner-${span}`,
      () => new THREE.PlaneGeometry(span - 3.6, 2.0),
    )
    for (const s of bridgeFractions) {
      const sm = c.sampleAt(s)
      const y = this._edgeY(sm, 0) - 0.06
      const inPit = c.wrapS(sm.s - pitStart) < laneLength
      const bridge = sponsorBridge.create({
        span,
        clearance: 8.8,
        footingY: (x) => {
          const ground =
            x < 0 && inPit ? pitSurfaceY(this, sm, x) : this._edgeY(sm, x)
          return ground - y - 0.25
        },
      })
      const mount = bridge.root
      mount.position.copy(sm.position)
      mount.position.y = y
      mount.quaternion.setFromRotationMatrix(
        _m2.makeBasis(sm.right, UP, _fb.crossVectors(sm.right, UP)),
      )
      for (const side of [-1, 1]) {
        const x = bridgeFootingX(span, side)
        const halfWidth = bridgeFooting.width / 2
        const halfDepth = bridgeFooting.depth / 2
        const corners = [
          [x - halfWidth, -halfDepth],
          [x + halfWidth, -halfDepth],
          [x + halfWidth, halfDepth],
          [x - halfWidth, halfDepth],
        ].map(([localX, localZ]) =>
          new THREE.Vector3(localX, 0, localZ)
            .applyQuaternion(mount.quaternion)
            .add(mount.position),
        )
        for (const [i, a] of corners.entries()) {
          const b = corners[(i + 1) % corners.length]
          this.barrierContacts.add(a.x, a.z, b.x, b.z)
        }
      }
      for (const dz of [-1, 1]) {
        const banner = new THREE.Mesh(bridgeBannerGeo, bridgeBannerMat)
        banner.position.set(0, 8.8, dz * 1.5)
        if (dz < 0) banner.rotation.y = Math.PI
        mount.add(banner)
      }
      group.add(mount)
    }
    return group
  },
}
