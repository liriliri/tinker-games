import { BOX_ROWS, pitBoxTexture } from '../environment/staticTextures'
import { boardOptions } from '../../textures/boardOptions'
/** Pit lane, start-line gantries and start lights. */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  GARAGE,
  GARAGE_FASCIA,
  createGarageInstances,
} from 'tinker-share/models/environments/pitlane/garage'
import {
  pitWallGeometry,
  pitWallMaterial,
} from 'tinker-share/models/environments/pitlane/pitWall'
import { tyreStackPart } from 'tinker-share/models/environments/barriers/tyreStack'
import { trolleyGeometry } from 'tinker-share/models/environments/pitlane/trolley'
import {
  spareWheelRackGeometry,
  spareWheelRackMaterial,
} from 'tinker-share/models/environments/pitlane/spareWheelRack'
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
import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { mapsToMaterial } from 'tinker-share/lib/textures/surface'

import type { BarrierContacts } from '../contact'
import { TEAMS } from '../../teams'
import {
  type EnvironmentCircuit,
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
import { UP, VERGE, crossSlope, vergeDroop } from '../../circuit/layout'
import { appendGridIndices, ribbonGeometry, stripGeometry } from '../geometry'
import { trackAsphaltMaps } from '../materials'

import { GARAGE_SIGN_ROWS, garageSignTexture } from '../environment/garage'
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import {
  float,
  materialColor,
  positionWorld,
  smoothstep as smoothstepNode,
  texture,
  uv as uvNode,
} from 'three/tsl'
import { applyBreakTiling } from 'tinker-share/shaders/surfaces/breakTiling.tsl'
import {
  asphaltDetail,
  DETAIL_WORLD_SIZE,
} from 'tinker-share/textures/road/asphaltDetail'
import { boardMaterial } from '../environment/textures'
import type { Environment } from '../environment'
import { Foundations } from './foundations'

const DEFAULT_PIT_LANE = { start: -420, length: 640, taper: 120 }

export function pitLayout(c: EnvironmentCircuit) {
  return c.track?.pitLane ?? DEFAULT_PIT_LANE
}
const shoulder = VERGE + 0.5
const laneEdge = 12.4
const apronEdge = 21

// Signed metres from the nearer end of the divider, positive inside the pits.
export function pitDepth(c: EnvironmentCircuit, s: number) {
  const { start, length, taper } = pitLayout(c)
  const d = c.wrapS(s - start + taper) - taper
  return Math.min(d, length - d)
}

export function pitWidth(depth: number, pitTaper: number) {
  return (
    lerp(shoulder, laneEdge + 0.65, smoothstep(-pitTaper, 0, depth)) +
    (apronEdge - laneEdge - 0.65) * smoothstep(0, 72, depth)
  )
}

export function pitSurfaceY(
  env: Environment,
  sm: EnvironmentCircuitSample,
  lat: number,
) {
  const hw = env.circuit.halfWidth
  const offset = Math.abs(lat) - hw
  if (offset < shoulder) {
    return (
      sm.position.y +
      crossSlope(hw, sm.banking, lat) -
      vergeDroop(hw, Math.abs(lat)) -
      0.045 * clamp((offset - VERGE) / 0.5, 0, 1)
    )
  }
  const road =
    sm.position.y +
    crossSlope(hw, sm.banking, -(hw + shoulder)) -
    vergeDroop(hw, hw + shoulder) -
    0.045
  const apron = env._edgeY(sm, -(hw + 2.4)) + 0.03 - 0.012 * (offset - 3.4)
  return lerp(road, apron, smoothstep(shoulder, 3.4, offset))
}

// The garage faces +Z. Block the full frontage, including the open doors.
function addGarageContacts(contacts: BarrierContacts, matrix: THREE.Matrix4) {
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const edge = (x0: number, z0: number, x1: number, z1: number, radius = 0) => {
    a.set(x0, 0, z0).applyMatrix4(matrix)
    b.set(x1, 0, z1).applyMatrix4(matrix)
    contacts.add(a.x, a.z, b.x, b.z, radius)
  }
  const half = GARAGE.width / 2
  edge(-half, 0, half, 0, 0.3)
  edge(-half, -GARAGE.depth, half, -GARAGE.depth)
  for (const x of [-half, half]) edge(x, -GARAGE.depth, x, 0)
}

// Tyre stacks are circular. The longer carts and tyre racks use a rounded
// footprint along their local X axis, including each instance's yaw.
function addEquipmentContacts(
  contacts: BarrierContacts,
  geometry: THREE.BufferGeometry,
  matrices: THREE.Matrix4[],
) {
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const radius = (max.z - min.z) / 2
  const z = (min.z + max.z) / 2
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  for (const matrix of matrices) {
    a.set(min.x + radius, 0, z).applyMatrix4(matrix)
    b.set(max.x - radius, 0, z).applyMatrix4(matrix)
    contacts.add(a.x, a.z, b.x, b.z, radius)
  }
}

export const pitlanePart = {
  _buildPitLane(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'PitLane'
    const hw = c.halfWidth

    const { start, length: laneLength, taper: pitTaper } = pitLayout(c)
    const sStart = c.wrapS(start)
    const span = laneLength + 2 * pitTaper
    const steps = Math.ceil(span / c.step)
    const inner = -(hw + 3.4),
      outer = -(hw + apronEdge)
    const pitY = (sm: EnvironmentCircuitSample, lat: number) =>
      pitSurfaceY(this, sm, lat)

    // Reuse each cross-section for the surface and both painted edges.
    const rows = Array.from({ length: steps + 1 }, (_, i) => {
      const d = (i / steps) * span - pitTaper
      const depth = Math.min(d, laneLength - d)
      const sm = c.sampleAt(sStart + d)
      const width = pitWidth(depth, pitTaper)
      const edge = sm.width - hw - 0.16
      const outside = lerp(edge, laneEdge, smoothstep(-pitTaper, 0, depth))
      const inside = lerp(edge, 3.75, smoothstep(-52, 0, depth))
      return { sm, d, width, edge, outside, inside }
    })
    const pos: number[] = [],
      uv: number[] = [],
      col: number[] = [],
      idx: number[] = []
    const columns = c.detail === 'low' ? 3 : 7
    for (const { sm, d, width } of rows) {
      for (let k = 0; k < columns; k++) {
        const offset = lerp(width, shoulder - 0.08, k / (columns - 1))
        const lat = -(hw + offset)
        _v.copy(sm.position).addScaledVector(sm.right, lat)
        _v.y = pitY(sm, lat)
        pos.push(_v.x, _v.y, _v.z)
        uv.push(-offset / 4, d / 4)
        const shade = lerp(0.88, 1, smoothstep(9, 15, offset))
        col.push(shade, shade, shade * 1.01)
      }
    }
    appendGridIndices(idx, steps + 1, columns)
    const g = ribbonGeometry(pos, uv, col, idx)

    const preview = c.detail === 'low'
    const materialKey = 'env/pitlane' + (preview ? '/preview' : '')
    const maps = trackAsphaltMaps('pit', preview)
    const laneMat = assets.material(materialKey, () => {
      const material = applyBreakTiling(
        new MeshStandardNodeMaterial({
          ...mapsToMaterial(maps),
          vertexColors: true,
          color: 0xb0b4b8,
          normalScale: new THREE.Vector2(1.15, 1.15),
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
      )
      const detail = assets.texture(
        'track/detail' + (preview ? '/preview' : ''),
        () => asphaltDetail.create(preview ? { size: 512 } : undefined),
      )
      const wear = texture(detail, positionWorld.xz.div(DETAIL_WORLD_SIZE))
      const roadTone = float(0.92)
        .add(wear.b.mul(0.18))
        .sub(wear.g.mul(0.13))
        .sub(wear.r.mul(0.3))

      // Accumulated rubber follows both wheel paths along the fast lane.
      const roadUv = uvNode().mul(4)
      const distance = roadUv.y
      const centre = distance.mul(0.047).sin().mul(0.25).add(7.9)
      const wheelDistance = roadUv.x.negate().sub(centre).abs().sub(0.83).abs()
      const rubber = float(1).sub(smoothstepNode(0.06, 0.32, wheelDistance))
      const streaks = smoothstepNode(
        -0.5,
        0.9,
        distance.mul(0.31).sin().add(distance.mul(0.079).sin().mul(0.7)),
      )
      const rubberTone = float(1).sub(
        rubber.mul(streaks.mul(0.24).add(0.13)).mul(wear.b.add(0.55)),
      )
      const base = (material.colorNode ?? materialColor) as Node<'vec3'>
      material.colorNode = base.mul(roadTone).mul(rubberTone)
      return material
    })
    const lane = new THREE.Mesh(g, laneMat)
    lane.name = 'PitSurface'
    lane.receiveShadow = true
    group.add(lane)

    const nBoxes = 10
    const boxSpacing = 17
    const boxOffset = Math.min(296, laneLength - nBoxes * boxSpacing - 12)
    const boxS = (i: number): number => sStart + boxOffset + i * boxSpacing

    {
      const lineMat = assets.material(
        'env/pitline',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xeeeee8,
            vertexColors: true,
            roughness: 0.6,
            metalness: 0,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3,
          }),
      )
      const lp: number[] = [],
        li: number[] = [],
        lc: number[] = []
      for (const edge of ['inside', 'outside'] as const) {
        const base = lp.length / 3
        for (const row of rows) {
          const { sm, d } = row
          const offset = row[edge]
          const half = 0.1 * smoothstep(0, 0.45, offset - row.edge)
          const blue =
            edge === 'inside' ? smoothstep(laneLength - 40, laneLength, d) : 0
          for (const delta of [-half, half]) {
            const lat = -(hw + offset) + delta
            _v.copy(sm.position).addScaledVector(sm.right, lat)
            _v.y = pitY(sm, lat) + 0.012
            lp.push(_v.x, _v.y, _v.z)
            lc.push(1 - 0.82 * blue, 1 - 0.6 * blue, 1)
          }
        }
        appendGridIndices(li, steps + 1, 2, base)
      }
      const lg = stripGeometry(lp, null, li)
      lg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3))
      const lines = new THREE.Mesh(lg, lineMat)
      lines.receiveShadow = true
      group.add(lines)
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
    boxes.receiveShadow = true
    group.add(boxes)

    const garageTransforms: THREE.Matrix4[] = []
    const foundations = new Foundations()
    const garagePad = {
      width: GARAGE.width,
      depth: GARAGE.depth + 0.6,
      z: (0.6 - GARAGE.depth) / 2,
    }
    const origin = new THREE.Vector3()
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
      origin.copy(sm.position).addScaledVector(sm.right, lat)
      origin.y = pitY(sm, lat)
      // Fixed garages must meet the pit apron even where its cut sits above
      // the surrounding terrain. Keep the slab level and extend it below grade.
      _q.setFromAxisAngle(UP, Math.atan2(sm.right.x, sm.right.z))
      let bottom = origin.y
      for (let i = 0; i <= 6; i++) {
        for (let j = 0; j <= 6; j++) {
          probe
            .set(
              (i / 6 - 0.5) * garagePad.width,
              0,
              0.6 - (j / 6) * garagePad.depth,
            )
            .applyQuaternion(_q)
            .add(origin)
          bottom = Math.min(bottom, this.terrainHeightAt(probe.x, probe.z))
        }
      }
      foundations.add(origin, _q, garagePad, bottom - 0.3)
      const transform = new THREE.Matrix4().compose(origin, _q, _one)
      garageTransforms.push(transform)
      addGarageContacts(this.barrierContacts, transform)

      const b = sp.length / 3
      const v0 = 1 - (i + 1) / GARAGE_SIGN_ROWS,
        v1 = 1 - i / GARAGE_SIGN_ROWS
      const yb = origin.y + GARAGE_FASCIA.bottom,
        yt = origin.y + GARAGE_FASCIA.top
      for (const [ex, u] of [
        [-GARAGE.width / 2 + 0.06, 0],
        [GARAGE.width / 2 - 0.06, 1],
      ]) {
        _v2
          .copy(origin)
          .addScaledVector(sm.tangent, ex)
          .addScaledVector(sm.right, GARAGE_FASCIA.front + 0.015)
        sp.push(_v2.x, yb, _v2.z, _v2.x, yt, _v2.z)
        suv.push(u, v0, u, v1)
      }
      sidx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3)

      const team = TEAMS[i % TEAMS.length]
      const kit = _col.set(team.secondary).getHex()
      const rngG = this.rngFor(`garage-${i}`)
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
    signs.receiveShadow = true
    foundations.attach(group)
    const garages = createGarageInstances(garageTransforms)
    // Let partitions and equipment shade the floor when sunlight enters a bay.
    for (const part of garages) part.castShadow = true
    group.add(...garages, signs)

    const wallGeo = assets.geometry('env/pitwall', () => {
      // Extend only the footing across the shoulder drop and module chords.
      const geometry = pitWallGeometry()
      const position = geometry.getAttribute('position')
      for (let i = 0; i < position.count; i++) {
        if (position.getY(i) < 0.001) position.setY(i, -0.12)
      }
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
      return geometry
    })
    const wallMat = assets.material('env/pitwall', pitWallMaterial)
    const wallModuleWidth = 6.1
    const wallCount = Math.ceil(laneLength / wallModuleWidth)
    const wallStep = laneLength / wallCount
    const wall = new THREE.InstancedMesh(wallGeo, wallMat, wallCount)
    const pitWallAds = boardOptions['env/boardPitwall']
    const modulesPerSponsor = 5
    const pwAdMat = boardMaterial(
      'env/pitwallAd',
      'env/boardPitwall',
      pitWallAds,
      { roughness: 0.96, metalness: 0, envMapIntensity: 0.15 },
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
      const sm = c.sampleAt(sStart + i * wallStep)
      const smB = c.sampleAt(sStart + (i + 1) * wallStep)
      wallStart.copy(sm.position).addScaledVector(sm.right, lat)
      wallEnd.copy(smB.position).addScaledVector(smB.right, lat)
      wallStart.y = pitY(sm, lat)
      wallEnd.y = pitY(smB, lat)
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

      const panel = Math.floor(i / modulesPerSponsor) % pitWallAds.panels
      const u0 = panel / pitWallAds.panels,
        u1 = (panel + 1) / pitWallAds.panels
      const b = apos.length / 3
      for (const [smj, u] of [
        [sm, u0],
        [smB, u1],
      ] as [EnvironmentCircuitSample, number][]) {
        _v2.copy(smj.position).addScaledVector(smj.right, lat + 0.24)
        const y = pitY(smj, lat)
        apos.push(_v2.x, y + 0.08, _v2.z, _v2.x, y + 1.03, _v2.z)
        auv.push(u, 0, u, 1)
      }
      // Normal must face the racing surface (+right); winding follows.
      aidx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3)
    }
    wall.instanceMatrix.needsUpdate = true
    const pwG = stripGeometry(apos, auv, aidx)
    const wallAd = new THREE.Mesh(pwG, pwAdMat)
    wallAd.receiveShadow = true
    group.add(wall, wallAd)

    const { geometry: stackGeo, material: stackMat } = tyreStackPart(
      this.detail === 'low' ? 'plain' : 'detailed',
    )
    const trolleyGeo = assets.geometry('env/trolley', trolleyGeometry)
    const kitMat = assets.material('env/pitkit', pitKitMaterial)
    const wheelRackMat = assets.material(
      'env/spareWheelRack',
      spareWheelRackMaterial,
    )

    const wheelRackDetail = preview ? 'low' : 'high'
    const wheelRackGeo = assets.geometry(
      'env/spareWheelRack/' + wheelRackDetail,
      () => spareWheelRackGeometry(wheelRackDetail),
    )

    const stackM: THREE.Matrix4[] = [],
      outdoorStacks: THREE.Matrix4[] = [],
      trolleyM: THREE.Matrix4[] = [],
      wheelRackM: THREE.Matrix4[] = []
    const rng = this.rngFor('pit-equipment')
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
        wheelRackM.push(_m.clone())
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
        const stack = _m.clone()
        stackM.push(stack)
        if (!inBay) outdoorStacks.push(stack)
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
    addEquipmentContacts(this.barrierContacts, stackGeo, outdoorStacks)
    addEquipmentContacts(this.barrierContacts, trolleyGeo, trolleyM)
    addEquipmentContacts(this.barrierContacts, wheelRackGeo, wheelRackM)
    const stacks = instancedMesh(stackGeo, stackMat, stackM, {
      castShadow: true,
      receiveShadow: true,
    })
    const trolleys = instancedMesh(trolleyGeo, kitMat, trolleyM, {
      castShadow: true,
      receiveShadow: true,
    })
    stacks.name = 'PitTyreStacks'
    trolleys.name = 'PitTrolleys'
    group.add(stacks, trolleys)
    const wheelRacks = new THREE.InstancedMesh(
      wheelRackGeo,
      wheelRackMat,
      wheelRackM.length,
    )
    wheelRacks.name = 'PitSpareWheelRacks'
    wheelRacks.castShadow = wheelRacks.receiveShadow = true
    const compoundColors = new Float32Array(wheelRackM.length * 3)
    const compoundRng = this.rngFor('pit-wheel-compounds')
    const COMPOUND = [0xc0392b, 0xd8c33a, 0xdadde0]
    wheelRackM.forEach((m, i) => {
      wheelRacks.setMatrixAt(i, m)
      _col.setHex(
        COMPOUND[Math.floor(compoundRng() * COMPOUND.length)],
        THREE.SRGBColorSpace,
      )
      compoundColors[i * 3] = _col.r
      compoundColors[i * 3 + 1] = _col.g
      compoundColors[i * 3 + 2] = _col.b
    })
    wheelRacks.instanceMatrix.needsUpdate = true
    wheelRacks.geometry.setAttribute(
      'aCompound',
      new THREE.InstancedBufferAttribute(compoundColors, 3),
    )
    group.add(wheelRacks)
    return group
  },
  _buildGantries(this: Environment): THREE.Group {
    const c = this.circuit
    const group = new THREE.Group()
    group.name = 'Gantries'
    const { taper } = pitLayout(c)
    const baseSpan = c.halfWidth * 2 + 22
    // Keep the lights centred while clearing the pit lane and its approaches.
    const spanAt = (s: number) => {
      const width = pitWidth(pitDepth(c, s), taper)
      return baseSpan + 2 * clamp(width - 7, 0, laneEdge - 7)
    }

    const bannerW = baseSpan - 5,
      bannerH = 2.1
    const bannerMat = boardMaterial(
      'env/gantryBanner',
      'env/boardGantry',
      boardOptions['env/boardGantry'],
      { roughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.9 },
    )
    const bannerGeo = assets.geometry(
      `env/gantryBanner-${baseSpan}`,
      () => new THREE.PlaneGeometry(bannerW, bannerH),
    )
    const place = (s: number, frameOnly: boolean) => {
      const sm = c.sampleAt(s)
      const y = this._edgeY(sm, 0) - 0.06
      const span = spanAt(sm.s)
      const inPit = pitDepth(c, sm.s) >= 0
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
      banner.receiveShadow = true
      banner.scale.x = (span - 5) / bannerW
      banner.position.y = 11.3
      mount.add(banner)
      group.add(mount)
    }
    const nearPedestrianBridge = (s: number) =>
      this.pedestrianBridgeS.some((bridgeS) => {
        const distance = c.wrapS(s - bridgeS)
        return Math.min(distance, c.length - distance) < 28
      })
    place(0, false)
    for (const zone of c.drsZones) {
      if (
        !nearPedestrianBridge(zone.startS) &&
        pitDepth(c, zone.startS) <= -taper - gantryFooting.depth
      )
        place(zone.startS, true)
    }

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
      const nearPit = pitDepth(c, s) > -taper - bridgeFooting.depth
      if (!nearStart && !nearDrs && !nearPit && !nearPedestrianBridge(s))
        bridgeFractions.push(s)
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
      `env/sponsorBridgeBanner-${baseSpan}`,
      () => new THREE.PlaneGeometry(baseSpan - 3.6, 2.0),
    )
    for (const s of bridgeFractions) {
      const sm = c.sampleAt(s)
      const y = this._edgeY(sm, 0) - 0.06
      const span = spanAt(sm.s)
      const inPit = pitDepth(c, sm.s) >= 0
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
        banner.receiveShadow = true
        banner.scale.x = (span - 3.6) / (baseSpan - 3.6)
        banner.position.set(0, 8.8, dz * 1.5)
        if (dz < 0) banner.rotation.y = Math.PI
        mount.add(banner)
      }
      group.add(mount)
    }
    return group
  },
}
