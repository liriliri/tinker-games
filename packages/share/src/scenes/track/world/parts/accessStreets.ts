import * as THREE from 'three'
import {
  campServiceStation,
  concessionKiosk,
  guardBooth,
  logisticsWarehouse,
  publicRestroom,
} from 'tinker-share/models/environments/buildings'
import { teamReception } from 'tinker-share/models/environments/pitlane'
import type { Environment } from '../environment'
import { appendGridIndices, ribbonGeometry } from '../geometry'
import {
  Foundations,
  SERVICE_BUILDING_FOOTPRINTS,
  type Footprint,
} from './foundations'
import { accessRoadMaterial } from './exteriorRoad'

export const streetColour = 0xf4f4f4
const laneColour = new THREE.Color(streetColour)
const halfLane = 3.2
const edgeOffsets = [halfLane, 0, -halfLane]

export interface StreetEnd {
  position: THREE.Vector3
  outward: THREE.Vector3
}

function exceedsGrade(a: THREE.Vector3, b: THREE.Vector3, limit: number) {
  return Math.abs(a.y - b.y) > Math.hypot(a.x - b.x, a.z - b.z) * limit
}

/** Grow local street blocks off the approach, shrinking the grid to fit. */
export function addAccessStreets(
  env: Environment,
  group: THREE.Group,
  material: THREE.Material,
  roadStart: number,
  plots: { left: number; right: number; halfDepth: number; paddock?: unknown },
) {
  const { left, right, halfDepth } = plots
  const infield = !!plots.paddock
  const rng = env.rngFor(
    infield ? 'access/infield/streets' : 'access/exterior/streets',
  )
  const spacing = 34 + rng() * 16
  const toWorld = (x: number, z: number) =>
    new THREE.Vector3(x, 0, z)
      .applyQuaternion(group.quaternion)
      .add(group.position)

  for (const blocks of [2, 1, 0]) {
    const nearZ = -halfDepth - 9
    const farZ = nearZ - blocks * spacing
    const minX = Math.min(left, blocks ? -22 : 0)
    const maxX = Math.max(right, blocks ? 22 : 0)
    const line = (x0: number, z0: number, x1: number, z1: number) =>
      new THREE.LineCurve(new THREE.Vector2(x0, z0), new THREE.Vector2(x1, z1))
    const streets = [line(0, roadStart, 0, farZ - halfLane)]
    for (let i = 0; i <= blocks; i++) {
      const z = nearZ - i * spacing
      streets.push(line(minX, z, maxX, z))
    }
    if (blocks) {
      const crossX = (right > -left ? maxX : minX) * 0.75
      streets.push(line(crossX, nearZ + halfLane, crossX, farZ - halfLane))
    }
    const position: number[] = []
    const uv: number[] = []
    const colour: number[] = []
    const indices: number[] = []
    const bounds: THREE.Box3[] = []
    let clear = true
    const ends: StreetEnd[] = []
    for (const curve of streets) {
      const divisions = Math.ceil(curve.getLength() / 2)
      const base = position.length / 3
      const surveyed: THREE.Vector3[][] = []
      for (let i = 0; i <= divisions; i++) {
        const previous = surveyed[i - 1]
        // Five samples cover about 10 m. Check both sustained grades and
        // short terrain breaks, since an average can hide a sharp step.
        const upstream = surveyed[i - 5]
        const t = i / divisions
        const p = curve.getPointAt(t)
        const tangent = curve.getTangentAt(t)
        const row = edgeOffsets.map((offset) =>
          toWorld(p.x + tangent.y * offset, p.y - tangent.x * offset),
        )
        const flatApron =
          !blocks || (p.y >= nearZ && p.x >= left && p.x <= right)
        const ground = row.map(({ x, z }) => env.terrainHeightAt(x, z))
        const crown = flatApron ? group.position.y : Math.max(...ground) + 0.07
        if (!flatApron && crown - Math.min(...ground) > 1.1) {
          clear = false
          break
        }
        for (const [column, vertex] of row.entries()) {
          if (
            env.infield(vertex.x, vertex.z) !== infield ||
            !env.isSiteClear(vertex.x, vertex.z, 6)
          ) {
            clear = false
            break
          }
          vertex.y = crown
          if (
            (previous && exceedsGrade(vertex, previous[column], 0.24)) ||
            (upstream && exceedsGrade(vertex, upstream[column], 0.16))
          ) {
            clear = false
            break
          }
          const shade = column === 1 ? 1 : 0.94
          position.push(vertex.x, vertex.y, vertex.z)
          uv.push(vertex.x / 4, vertex.z / 4)
          colour.push(
            laneColour.r * shade,
            laneColour.g * shade,
            laneColour.b * shade,
          )
        }
        if (!clear) break
        if (previous)
          bounds.push(new THREE.Box3().setFromPoints([...previous, ...row]))
        surveyed.push(row)
      }
      if (!clear) break
      if (curve === streets[0]) {
        ends.push({
          position: surveyed[divisions][1],
          outward: toWorld(0, -1).sub(group.position).normalize(),
        })
      } else if (curve.getTangent(0).x !== 0) {
        const direction = toWorld(1, 0).sub(group.position).normalize()
        ends.push(
          { position: surveyed[0][1], outward: direction.clone().negate() },
          { position: surveyed[divisions][1], outward: direction },
        )
      }
      appendGridIndices(indices, divisions + 1, edgeOffsets.length, base)
    }
    if (!clear) continue
    const mesh = new THREE.Mesh(
      ribbonGeometry(position, uv, colour, indices),
      material,
    )
    mesh.name = infield ? 'InfieldStreets' : 'ExteriorStreets'
    mesh.receiveShadow = true
    env.group.add(mesh)
    env.accessBounds.push(...bounds)
    for (const street of streets) {
      const direction = street.getTangent(0)
      for (const side of [-1, 1]) {
        for (
          let distance = 13;
          distance < street.getLength() - 9;
          distance += 15
        ) {
          const p = street.getPoint(distance / street.getLength())
          const facing = toWorld(-direction.y * side, direction.x * side).sub(
            group.position,
          )
          const edge = toWorld(p.x, p.y).addScaledVector(
            facing,
            -(halfLane + 8),
          )
          env.streetFrontages.push({ position: edge, facing })
        }
      }
    }
    return ends
  }
  return []
}

/** Connect the closest districts first, trying different street ends at each. */
export function connectAccessStreets(
  env: Environment,
  districts: StreetEnd[][],
  infield: boolean,
) {
  if (districts.length < 2) return
  const edges = districts
    .flatMap((ends, from) =>
      ends.flatMap((a) =>
        districts.slice(from + 1).flatMap((other, index) =>
          other.map((b) => ({
            from,
            to: from + 1 + index,
            a,
            b,
            length: a.position.distanceTo(b.position),
          })),
        ),
      ),
    )
    .sort((a, b) => a.length - b.length)
  const groups = districts.map((_, i) => i)
  let material: THREE.Material | undefined
  for (const { from, to, a, b, length } of edges) {
    if (groups[from] === groups[to] || length < 32 || length > 780) continue
    const direction = b.position.clone().sub(a.position).setY(0).normalize()
    if (a.outward.dot(direction) < -0.25 || b.outward.dot(direction) > 0.25)
      continue
    const handle = Math.min(length * 0.34, 90)
    const normal = new THREE.Vector3(-direction.z, 0, direction.x)
    for (const offset of [0, 45, -45, 90, -90]) {
      const start = a.position.clone().addScaledVector(a.outward, handle * 0.55)
      const finish = b.position
        .clone()
        .addScaledVector(b.outward, handle * 0.55)
      const curve =
        offset === 0
          ? new THREE.CubicBezierCurve3(
              a.position,
              a.position.clone().addScaledVector(a.outward, handle),
              b.position.clone().addScaledVector(b.outward, handle),
              b.position,
            )
          : new THREE.CatmullRomCurve3([
              a.position,
              start,
              a.position
                .clone()
                .lerp(b.position, 0.5)
                .addScaledVector(normal, offset),
              finish,
              b.position,
            ])
      const steps = Math.ceil(curve.getLength() / 3)
      const positions: number[] = [],
        uv: number[] = [],
        colours: number[] = [],
        indices: number[] = []
      const bounds: THREE.Box3[] = []
      const finishTangent = b.outward.clone().negate()
      let previous: THREE.Vector3[] | undefined
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const center = curve.getPointAt(t)
        const tangent = curve.getTangentAt(t).setY(0).normalize()
        const endBlend =
          1 - THREE.MathUtils.smoothstep(Math.min(i, steps - i), 0, 4)
        if (i < steps / 2) tangent.lerp(a.outward, endBlend).normalize()
        else tangent.lerp(finishTangent, endBlend).normalize()
        const row = edgeOffsets.map(
          (offset) =>
            new THREE.Vector3(
              center.x + tangent.z * offset,
              0,
              center.z - tangent.x * offset,
            ),
        )
        if (
          row.some(
            ({ x, z }) =>
              env.infield(x, z) !== infield ||
              (i > 2 && i < steps - 2 && !env.isSiteClear(x, z, 3)),
          )
        )
          break
        const ground = row.map(({ x, z }) => env.terrainHeightAt(x, z))
        const grade = Math.max(...ground) + 0.08
        const join = THREE.MathUtils.smoothstep(Math.min(i, steps - i), 0, 3)
        const y = THREE.MathUtils.lerp(center.y, grade, join)
        row.forEach((vertex) => {
          vertex.y = y
        })
        if (
          grade - Math.min(...ground) > 1.15 ||
          (previous && exceedsGrade(row[1], previous[1], 0.15))
        )
          break
        for (const vertex of row) {
          positions.push(vertex.x, vertex.y, vertex.z)
          uv.push(vertex.x / 4, vertex.z / 4)
          colours.push(laneColour.r, laneColour.g, laneColour.b)
        }
        if (previous)
          bounds.push(new THREE.Box3().setFromPoints([...previous, ...row]))
        previous = row
      }
      if (bounds.length !== steps) continue
      appendGridIndices(indices, steps + 1, edgeOffsets.length)
      material ??= accessRoadMaterial(env.detail === 'low')
      const mesh = new THREE.Mesh(
        ribbonGeometry(positions, uv, colours, indices),
        material,
      )
      mesh.name = infield ? 'InfieldStreetConnector' : 'ExteriorStreetConnector'
      mesh.receiveShadow = true
      env.group.add(mesh)
      env.accessBounds.push(...bounds)
      const removed = groups[to]
      groups.forEach((group, index) => {
        if (group === removed) groups[index] = groups[from]
      })
      for (let i = 12; i < steps - 12; i += 15) {
        const point = curve.getPointAt(i / steps)
        const tangent = curve
          .getTangentAt(i / steps)
          .setY(0)
          .normalize()
        for (const side of [-1, 1]) {
          const facing = new THREE.Vector3(
            tangent.z * side,
            0,
            -tangent.x * side,
          )
          const position = point
            .clone()
            .addScaledVector(facing, -(halfLane + 8))
          env.streetFrontages.push({ position, facing })
        }
      }
      break
    }
  }
}

/** Pitlane/service buildings occupy selected street-facing sites. */
export function addStreetBuildings(env: Environment) {
  const rng = env.rngFor('access/streetBuildings')
  const up = new THREE.Vector3(0, 1, 0)
  const mainPool: {
    name: string
    footprint: Footprint
    clearance: number
    build: () => THREE.Object3D
  }[] = [
    {
      name: 'StreetLogisticsWarehouse',
      footprint: SERVICE_BUILDING_FOOTPRINTS.warehouse,
      clearance: 2.5,
      build: () => logisticsWarehouse.create({ detail: env.detail }).root,
    },
    {
      name: 'StreetTeamReception',
      footprint: SERVICE_BUILDING_FOOTPRINTS.reception,
      clearance: 2.5,
      build: () => teamReception.create({ detail: env.detail }).root,
    },
    {
      name: 'StreetConcessionKiosk',
      footprint: SERVICE_BUILDING_FOOTPRINTS.kiosk,
      clearance: 1.5,
      build: () => concessionKiosk.create().root,
    },
    {
      name: 'StreetPublicRestroom',
      footprint: SERVICE_BUILDING_FOOTPRINTS.restroom,
      clearance: 1.5,
      build: () => publicRestroom.create().root,
    },
  ]
  const sidePool: typeof mainPool = [
    {
      name: 'StreetConcessionKiosk',
      footprint: SERVICE_BUILDING_FOOTPRINTS.kiosk,
      clearance: 1.5,
      build: () => concessionKiosk.create().root,
    },
    {
      name: 'StreetPublicRestroom',
      footprint: SERVICE_BUILDING_FOOTPRINTS.restroom,
      clearance: 1.5,
      build: () => publicRestroom.create().root,
    },
    {
      name: 'StreetCampServiceStation',
      footprint: SERVICE_BUILDING_FOOTPRINTS.camp,
      clearance: 1.5,
      build: () => campServiceStation.create().root,
    },
    {
      name: 'StreetGuardBooth',
      footprint: SERVICE_BUILDING_FOOTPRINTS.booth,
      clearance: 1.2,
      build: () => guardBooth.create().root,
    },
  ]
  const group = new THREE.Group()
  group.name = 'StreetBuildings'
  const foundations = new Foundations()
  const forward = new THREE.Vector3()
  const infieldOnly = env.streetFrontages.some(({ position }) =>
    env.infield(position.x, position.z),
  )
  for (const { position, facing, mainRoad } of env.streetFrontages) {
    const { x, z } = position
    if (infieldOnly && !env.infield(x, z)) continue
    if (group.children.length && rng() > (mainRoad ? 0.92 : 0.78)) continue
    if (env.terrainSlopeAt(x, z, 4) > 0.2) continue
    forward.copy(facing).setY(0).normalize()
    const pool = mainRoad ? mainPool : sidePool
    const start = Math.floor(rng() * pool.length)
    for (let i = 0; i < pool.length; i++) {
      const spec = pool[(start + i) % pool.length]
      // Set deeper buildings back from the road edge so their front sits on the frontage line.
      const pushBack = Math.max(0, spec.footprint.depth / 2 - 4)
      const origin = new THREE.Vector3(
        x - forward.x * pushBack,
        0,
        z - forward.z * pushBack,
      )
      const yaw = new THREE.Quaternion().setFromAxisAngle(
        up,
        Math.atan2(forward.x, forward.z),
      )
      if (
        !foundations.place(
          env,
          origin,
          yaw,
          spec.footprint,
          Math.max(spec.clearance, 8.4),
        )
      )
        continue
      const root = spec.build()
      root.name = spec.name
      root.position.copy(origin)
      root.quaternion.copy(yaw)
      root.updateMatrixWorld(true)
      env.accessBounds.push(
        new THREE.Box3().setFromObject(root).expandByScalar(1),
      )
      group.add(root)
      break
    }
  }
  foundations.attach(group)
  if (group.children.length) env.group.add(group)
}
