import * as THREE from 'three'
import {
  campServiceStation,
  concessionKiosk,
  guardBooth,
  publicRestroom,
} from 'tinker-share/models/environments/buildings'
import type { Environment } from '../environment'
import { surveyRoadSection } from './exteriorRoad'
import { buildInfieldRoadGraphMesh } from './roadGraph'
import {
  Foundations,
  SERVICE_BUILDING_FOOTPRINTS as serviceFootprints,
  type Footprint,
} from './foundations'

type ParcelUse = 'service' | 'parking' | 'meadow' | 'woodland'
export type InfieldZone = ParcelUse | 'paddock'

interface Parcel {
  start: number
  end: number
  side: number
  depth: number
  startLean: number
  endLean: number
  use: ParcelUse
}

const groundTint: Record<ParcelUse, [number, number, number]> = {
  service: [1.14, 1.02, 0.9],
  parking: [0.93, 0.88, 0.86],
  meadow: [1.12, 1.16, 1.02],
  woodland: [0.84, 0.93, 0.82],
}

const pitch = 4
const up = new THREE.Vector3(0, 1, 0)

function roadShift(offset: number, lean: number) {
  return 100 * lean * Math.tanh(offset / 100)
}

function surveyLine(
  env: Environment,
  center: THREE.Vector3,
  direction: THREE.Vector3,
  width: number,
  reach: number,
  bend?: { axis: THREE.Vector3; lean: number },
) {
  const sample = (offset: number) => {
    let x = center.x + direction.x * offset
    let z = center.z + direction.z * offset
    let dx = direction.x
    let dz = direction.z
    if (bend) {
      const shift = roadShift(offset, bend.lean)
      const gradient = bend.lean * (1 - Math.tanh(offset / 100) ** 2)
      x += bend.axis.x * shift
      z += bend.axis.z * shift
      dx += bend.axis.x * gradient
      dz += bend.axis.z * gradient
    }
    const scale = Math.hypot(dx, dz)
    return surveyRoadSection(env, x, z, dx / scale, dz / scale, true, width)
  }
  const middle = sample(0)
  if (!middle) return
  function extend(side: number) {
    const rows: THREE.Vector3[][] = []
    let previous = middle!
    for (let offset = pitch; offset <= reach; offset += pitch) {
      const row = sample(offset * side)
      if (!row || Math.abs(row[1].y - previous[1].y) > pitch * 0.13) break
      rows.push(row)
      previous = row
    }
    return rows
  }
  const before = extend(-1)
  const after = extend(1)
  return {
    rows: [...before.reverse(), middle, ...after],
    junction: middle[1],
    before: before.length * pitch,
    after: after.length * pitch,
  }
}

/** Lay out the service spine and transverse roads before assigning infield land use. */
export function planInfieldRoads(
  env: Environment,
  junction: THREE.Vector3,
  tangent: THREE.Vector3,
) {
  const plans = [0, -20, 20, -40, 40].flatMap((angle) => {
    const direction = tangent
      .clone()
      .applyAxisAngle(up, THREE.MathUtils.degToRad(angle))
    const spine = surveyLine(env, junction, direction, 4.2, env.radius * 2)
    if (!spine || spine.rows.length * pitch < 108) return []
    const across = direction.clone().applyAxisAngle(up, Math.PI / 2)
    const crosses = []
    const rng = env.rngFor('access/infield/junctions')
    let nextJunction = 10 + Math.floor(rng() * 5)
    const targetCrosses = THREE.MathUtils.clamp(
      Math.round((spine.rows.length * pitch) / 180),
      2,
      6,
    )
    const junctionSpacing = Math.max(
      21,
      Math.ceil((spine.rows.length - 20) / targetCrosses),
    )
    // Survey multiple potential junctions in order along the spine.
    for (let i = 10; i < spine.rows.length - 10; i += 6) {
      const center = spine.rows[i][1]
      if (i < nextJunction || center.distanceTo(spine.junction) < 72) continue
      const preferred = rng() < 0.5 ? 0.3 : -0.3
      const variants = [preferred, -preferred, 0].flatMap((lean) => {
        const road = surveyLine(env, center, across, 3.2, 280, {
          axis: direction,
          lean,
        })
        if (
          !road ||
          Math.min(road.before, road.after) < 17 ||
          road.before + road.after < 70
        )
          return []
        return [{ ...road, lean }]
      })
      const score = ({ before, after, lean }: (typeof variants)[number]) =>
        before + after + (lean === preferred ? 18 : 0)
      const cross = variants.sort((a, b) => score(b) - score(a))[0]
      if (!cross) continue
      crosses.push({ index: i, ...cross })
      if (crosses.length === targetCrosses) break
      nextJunction =
        i + Math.max(21, junctionSpacing + Math.round((rng() - 0.5) * 10))
    }
    return [{ direction, across, spine, crosses }]
  })
  const score = (plan: (typeof plans)[number]) =>
    plan.spine.rows.length * pitch +
    plan.crosses.reduce(
      (sum, cross) => sum + (cross.before + cross.after) * 0.6,
      0,
    )
  return plans.sort((a, b) => score(b) - score(a))[0]
}

export function buildInfieldRoads(
  env: Environment,
  plan: NonNullable<ReturnType<typeof planInfieldRoads>>,
  paddock: {
    origin: THREE.Vector3
    yaw: THREE.Quaternion
    plots: { left: number; right: number; halfDepth: number }
  },
) {
  const { spine, crosses, direction, across } = plan

  const terrain = env.terrain!.mesh.geometry
  const position = terrain.getAttribute('position')
  const colour = terrain.getAttribute('color')
  const start = spine.rows[0][1]
  const length = (spine.rows.length - 1) * pitch
  const boundaries = [0, ...crosses.map(({ index }) => index * pitch), length]
  const edge = { before: 0, after: 0, lean: 0 }
  const rows = [edge, ...crosses, edge]
  const parcels: Parcel[] = []
  for (let i = 1; i < boundaries.length; i++) {
    const begin = boundaries[i - 1]
    const end = boundaries[i]
    for (const side of [-1, 1]) {
      const key = side < 0 ? 'before' : 'after'
      const depth = Math.max(rows[i - 1][key], rows[i][key])
      if (end - begin < 16 || depth < 14) continue
      parcels.push({
        start: begin,
        end,
        side,
        depth,
        startLean: rows[i - 1].lean,
        endLean: rows[i].lean,
        use: 'meadow',
      })
    }
  }

  const at = (along: number, offset: number) =>
    start
      .clone()
      .addScaledVector(direction, along)
      .addScaledVector(across, offset)
  const withinParcel = (parcel: Parcel, along: number, offset: number) =>
    along >= parcel.start + roadShift(offset, parcel.startLean) &&
    along < parcel.end + roadShift(offset, parcel.endLean) &&
    offset * parcel.side >= 5 &&
    Math.abs(offset) <= parcel.depth
  const parcelCoordinates = (x: number, z: number) => ({
    along: (x - start.x) * direction.x + (z - start.z) * direction.z,
    offset: (x - start.x) * across.x + (z - start.z) * across.z,
  })
  const drivePosition =
    (spine.junction.x - start.x) * direction.x +
    (spine.junction.z - start.z) * direction.z
  const priority = (parcel: Parcel) =>
    Math.abs((parcel.start + parcel.end) / 2 - drivePosition)
  const accessOrder = [...parcels].sort((a, b) => priority(a) - priority(b))
  const buildingBoxes: THREE.Box3[] = []
  const buildings = new THREE.Group()
  buildings.name = 'InfieldBuildings'
  const foundations = new Foundations()

  const placeInParcel = (
    parcel: Parcel,
    along: number,
    offset: number,
    name: string,
    footprint: Footprint,
    build: () => THREE.Object3D,
    setbackClearance = 1.2,
  ) => {
    const halfW = footprint.width / 2
    const halfD = footprint.depth / 2
    const corners = [
      [along - halfW, offset - parcel.side * halfD],
      [along + halfW, offset - parcel.side * halfD],
      [along - halfW, offset + parcel.side * halfD],
      [along + halfW, offset + parcel.side * halfD],
    ]
    if (
      corners.some(([a, o]) => {
        const pt = at(a, o)
        return !withinParcel(parcel, a, o) || !env.infield(pt.x, pt.z)
      })
    )
      return false
    const origin = at(along, offset)
    const facing = across.clone().multiplyScalar(-parcel.side)
    const yaw = new THREE.Quaternion().setFromAxisAngle(
      up,
      Math.atan2(facing.x, facing.z),
    )
    if (!foundations.place(env, origin, yaw, footprint, Math.max(setbackClearance, 8.4)))
      return false
    const root = build()
    root.name = name
    root.position.copy(origin)
    root.quaternion.copy(yaw)
    root.updateMatrixWorld(true)
    buildings.add(root)
    const box = new THREE.Box3().setFromObject(root).expandByScalar(1)
    buildingBoxes.push(box)
    env.accessBounds.push(box)
    return true
  }

  // Major structures (parking, garages, warehouses, receptions) are placed from
  // track data in `facilities`; only small service buildings remain procedural here.
  const usedCursor = new Map<Parcel, number>()
  const rng = env.rngFor('access/infield/parcels')

  const tryPlaceOnParcel = (
    parcel: Parcel,
    along: number,
    name: string,
    footprint: Footprint,
    setbacks: number[],
    build: () => THREE.Object3D,
    clearance = 0.7,
  ) => {
    const { width } = footprint
    const candidates = [along, (parcel.start + parcel.end) / 2]
    for (const target of candidates) {
      if (
        target - width / 2 < parcel.start + 2 ||
        target + width / 2 > parcel.end - 2
      )
        continue
      for (const setback of setbacks) {
        if (
          placeInParcel(
            parcel,
            target,
            parcel.side * setback,
            name,
            footprint,
            build,
            clearance,
          )
        )
          return target + width / 2
      }
    }
    return undefined
  }

  // 1) Fill up to 6 service/paddock parcels with rows of garages, warehouses, and receptions.
  const serviceParcelLimit = 6
  let serviceParcels = 0
  for (const parcel of accessOrder) {
    if (parcel.use !== 'meadow') continue
    const span = parcel.end - parcel.start
    if (span < 24 || parcel.depth < 20) continue
    if (serviceParcels >= serviceParcelLimit) break

    let cursor = usedCursor.get(parcel) ?? parcel.start + 3
    let placedHere = 0
    const footprint = serviceFootprints.kiosk
    const right = tryPlaceOnParcel(
      parcel,
      cursor + footprint.width / 2,
      'InfieldConcessionKiosk',
      footprint,
      [10.6, 12.5],
      () =>
        concessionKiosk.create({ detail: env.detail === 'low' ? 'low' : 'high' })
          .root,
    )
    if (right !== undefined) {
      cursor = Math.max(cursor, right) + 3
      placedHere++
    }

    // If the parcel still has room at the far end, add a small support building.
    if (placedHere && cursor + 9 < parcel.end - 2) {
      const right = tryPlaceOnParcel(
        parcel,
        cursor + serviceFootprints.restroom.width / 2,
        'InfieldPublicRestroom',
        serviceFootprints.restroom,
        [10.2, 12.5],
        () =>
          publicRestroom.create({ detail: env.detail === 'low' ? 'low' : 'high' })
            .root,
      )
      if (right !== undefined) {
        cursor = Math.max(cursor, right) + 4
      }
    }

    if (placedHere) {
      usedCursor.set(parcel, cursor)
      parcel.use = 'service'
      serviceParcels++
    }
  }

  // Fallback to streetFrontages only if no paddock buildings could be placed.
  if (!serviceParcels) {
    for (const parcel of accessOrder) {
      if (
        parcel.use !== 'meadow' ||
        parcel.end - parcel.start < 43 ||
        parcel.depth < 29
      )
        continue
      const facing = across.clone().multiplyScalar(-parcel.side)
      const frontages = []
      for (
        let along = parcel.start + 15;
        along < parcel.end - 12;
        along += 16
      ) {
        const position = at(along, parcel.side * 15)
        if (
          !withinParcel(parcel, along, parcel.side * 15) ||
          !env.infield(position.x, position.z) ||
          !env.isSiteClear(position.x, position.z, 8, 0.08)
        )
          continue
        frontages.push({ position, facing, mainRoad: true })
      }
      if (!frontages.length) continue
      env.streetFrontages.push(...frontages)
      parcel.use = 'service'
      break
    }
  }

  // 2) Add guard booths near the spine junction / cross-road entries (up to 4 total).
  let booths = buildings.getObjectByName('ParkingGuardBooth') ? 1 : 0
  if (booths < 4) {
    for (const parcel of accessOrder) {
      if (booths >= 4) break
      if (parcel.use === 'woodland' || parcel.end - parcel.start < 16) continue
      const cursor = usedCursor.get(parcel)
      const along =
        cursor !== undefined
          ? cursor + 3
          : Math.min(
              parcel.end - 5,
              Math.max(parcel.start + 5, drivePosition + 8),
            )
      const right = tryPlaceOnParcel(
        parcel,
        along,
        'InfieldGuardBooth',
        serviceFootprints.booth,
        [8.5, 10.5],
        () =>
          guardBooth.create({ detail: env.detail === 'low' ? 'low' : 'high' })
            .root,
      )
      if (right !== undefined) {
        usedCursor.set(parcel, right + 4)
        booths++
      }
    }
  }

  // 3) Populate remaining meadow parcels with camp hubs & fan service kiosks.
  const openMeadows = accessOrder.filter(
    (p) => p.use === 'meadow' && p.end - p.start >= 16,
  )
  const pool = [
    {
      name: 'InfieldCampServiceStation',
      footprint: serviceFootprints.camp,
      setbacks: [10.6, 13],
      build: () =>
        campServiceStation.create({
          detail: env.detail === 'low' ? 'low' : 'high',
        }).root,
    },
    {
      name: 'InfieldPublicRestroom',
      footprint: serviceFootprints.restroom,
      setbacks: [10.2, 12.5],
      build: () =>
        publicRestroom.create({ detail: env.detail === 'low' ? 'low' : 'high' })
          .root,
    },
    {
      name: 'InfieldConcessionKiosk',
      footprint: serviceFootprints.kiosk,
      setbacks: [10.6, 13],
      build: () =>
        concessionKiosk.create({ detail: env.detail === 'low' ? 'low' : 'high' })
          .root,
    },
  ]
  for (const [idx, parcel] of openMeadows.entries()) {
    let cursor = usedCursor.get(parcel) ?? parcel.start + 3
    let step = 0
    while (cursor + 7 < parcel.end - 2 && step < 12) {
      const item = pool[(idx + step) % pool.length]
      step++
      const right = tryPlaceOnParcel(
        parcel,
        cursor + item.footprint.width / 2,
        item.name,
        item.footprint,
        item.setbacks,
        item.build,
        0.8,
      )
      if (right !== undefined) {
        cursor = Math.max(cursor, right) + 3.5
      } else {
        cursor += item.footprint.width + 2
      }
    }
    usedCursor.set(parcel, cursor)
  }

  foundations.attach(buildings)
  if (buildings.children.length) env.group.add(buildings)

  // Trim dead-end road arms that don't reach ServiceRoad and have no buildings along them.
  const c = env.circuit
  const isNearServiceRoad = (p: THREE.Vector3) => {
    const near = c.nearest(p)
    const side = Math.sign(near.lateral) || 1
    const barrier = env._outerBarrierWidth(c.sampleIndex(near.s), side)
    return Math.abs(near.lateral) < barrier + 19.9
  }
  const hasBuildingNear = (p: THREE.Vector3, radius = 18) =>
    buildingBoxes.some(
      (b) =>
        p.x >= b.min.x - radius &&
        p.x <= b.max.x + radius &&
        p.z >= b.min.z - radius &&
        p.z <= b.max.z + radius,
    )
  const trimRows = (rows: THREE.Vector3[][], minKeepIdx: number, maxKeepIdx: number) => {
    let start = 0
    if (!isNearServiceRoad(rows[0][1])) {
      while (start < minKeepIdx && !hasBuildingNear(rows[start][1])) start++
      start = Math.max(0, start - 1)
    }
    let end = rows.length - 1
    if (!isNearServiceRoad(rows[end][1])) {
      while (end > maxKeepIdx && !hasBuildingNear(rows[end][1])) end--
      end = Math.min(rows.length - 1, end + 1)
    }
    return { rows: rows.slice(start, end + 1), startOffset: start }
  }
  const prunedCrosses: { index: number; rows: THREE.Vector3[][] }[] = []
  for (const cross of crosses) {
    const jPt = spine.rows[cross.index][1]
    let jIdx = 0
    let bestD = Infinity
    for (let i = 0; i < cross.rows.length; i++) {
      const d = cross.rows[i][1].distanceToSquared(jPt)
      if (d < bestD) {
        bestD = d
        jIdx = i
      }
    }
    const { rows } = trimRows(cross.rows, jIdx, jIdx)
    if (rows.length >= 2) prunedCrosses.push({ index: cross.index, rows })
  }
  const networkMesh = buildInfieldRoadGraphMesh(
    env,
    spine.rows,
    prunedCrosses,
    3.2,
    0.91,
  )
  if (networkMesh) env.group.add(networkMesh)

  // Reserve distant untouched deep parcels as woodland.
  if (env.landscape.trees !== 'none') {
    const open = accessOrder.filter(
      ({ use, depth }) => use === 'meadow' && depth >= 30,
    )
    for (const parcel of open.slice(Math.ceil(open.length / 2)))
      if (rng() < 0.7 || parcel === open.at(-1)) parcel.use = 'woodland'
  }

  const parcelAt = (x: number, z: number) => {
    const { along, offset } = parcelCoordinates(x, z)
    const parcel = parcels.find((p) => withinParcel(p, along, offset))
    return parcel && { parcel, offset }
  }
  const local = new THREE.Vector3()
  const inverse = paddock.yaw.clone().invert()
  env.infieldZoneAt = (x, z) => {
    local
      .set(x - paddock.origin.x, 0, z - paddock.origin.z)
      .applyQuaternion(inverse)
    const { left, right, halfDepth } = paddock.plots
    if (local.x >= left && local.x <= right && Math.abs(local.z) <= halfDepth)
      return 'paddock'
    return parcelAt(x, z)?.parcel.use
  }

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const z = position.getZ(i)
    const hit = parcelAt(x, z)
    if (!hit || !env.infield(x, z) || !env.isSiteClear(x, z, 3)) continue
    const { parcel, offset } = hit
    const factor =
      1 -
      THREE.MathUtils.smoothstep(
        Math.abs(offset),
        parcel.depth * 0.78,
        parcel.depth,
      )
    const [r, g, b] = groundTint[parcel.use]
    colour.setXYZ(
      i,
      colour.getX(i) * THREE.MathUtils.lerp(1, r, factor),
      colour.getY(i) * THREE.MathUtils.lerp(1, g, factor),
      colour.getZ(i) * THREE.MathUtils.lerp(1, b, factor),
    )
  }
  colour.needsUpdate = true
}
