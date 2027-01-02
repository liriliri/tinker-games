import * as THREE from 'three'
import { Kit } from 'tinker-share/lib/models/kit'
import type { Environment } from '../environment'
import {
  addAccessStreets,
  addStreetBuildings,
  connectAccessStreets,
  type StreetEnd,
  streetColour,
} from './accessStreets'
import {
  accessRoadMaterial,
  buildExteriorRoad,
  planExteriorRoad,
  roadHeightAt,
} from './exteriorRoad'
import { buildInfieldRoads, planInfieldRoads } from './infieldRoads'
import { pitDepth, pitLayout } from './pitlane'
import { addRoadsidePlots, halfRoad, roadsidePlots } from './parking'

const roadWidth = halfRoad * 2
const roadStart = -halfRoad
const up = new THREE.Vector3(0, 1, 0)

function findSite(
  env: Environment,
  exterior: boolean,
  plots: ReturnType<typeof roadsidePlots>,
  sector = 0,
  occupied: THREE.Vector3[] = [],
) {
  const c = env.circuit
  const { left, right, hotelSide, halfDepth } = plots
  const rng = env.rngFor(
    exterior ? 'access/exterior/site' : 'access/infield/site',
  )
  const start = 320 + rng() * 440 + sector * c.length
  const sideOrder = rng() < 0.5 ? [-1, 1] : [1, -1]
  const probe = new THREE.Vector3()
  for (const setback of exterior ? [138, 156, 168] : [75, 96, 114, 135, 158]) {
    for (let distance = 0; distance < c.length; distance += 32) {
      const s = c.wrapS(start + distance)
      if (pitDepth(c, s) > -pitLayout(c).taper) continue
      const i = c.sampleIndex(s)
      const sample = c.samples[i]
      if (Math.abs(sample.curvature) > 0.009) continue
      for (const side of sideOrder) {
        const ix = env._ci(i, side)
        if (env.corr.skip[ix] || env.corr.tail[ix] < 9.4) continue
        const outward = sample.right
          .clone()
          .setY(0)
          .normalize()
          .multiplyScalar(side)
        const yaw = new THREE.Quaternion().setFromAxisAngle(
          up,
          Math.atan2(-outward.x, -outward.z),
        )
        const origin = sample.position.clone().addScaledVector(outward, setback)
        if (
          env.infield(origin.x, origin.z) === exterior ||
          occupied.some((placed) => placed.distanceToSquared(origin) < 230 ** 2)
        )
          continue
        const point = (x: number, z: number) =>
          probe.set(x, 0, z).applyQuaternion(yaw).add(origin)
        const entrance = setback - env.corr.barrier[ix] - 7.9
        if (entrance < halfDepth + 24) continue
        let clear = true
        for (let z = roadStart; z < entrance; z += 4) {
          const p = point(0, z)
          if (!env.isSiteClear(p.x, p.z, 5)) {
            clear = false
            break
          }
        }
        if (!clear) continue
        if (hotelSide) {
          const h = point((hotelSide < 0 ? left : right) / 2, 0)
          if (
            c.samples.some(
              ({ position }) =>
                (position.x - h.x) ** 2 + (position.z - h.z) ** 2 < 131 ** 2,
            )
          )
            continue
        }
        const columns = Math.ceil((right - left + 10) / 5)
        const rows = Math.ceil((2 * halfDepth + 10) / 5)
        let low = Infinity,
          high = -Infinity
        for (let column = 0; column <= columns && clear; column++) {
          const x = THREE.MathUtils.lerp(left - 5, right + 5, column / columns)
          for (let row = 0; row <= rows; row++) {
            const z = THREE.MathUtils.lerp(
              -halfDepth - 5,
              halfDepth + 5,
              row / rows,
            )
            const p = point(x, z)
            const y = env.terrainHeightAt(p.x, p.z)
            low = Math.min(low, y)
            high = Math.max(high, y)
            if (high - low > 5 || !env.isSiteClear(p.x, p.z, 18)) {
              clear = false
              break
            }
          }
        }
        const grade = (high + low) / 2
        if (
          !clear ||
          Math.abs(grade - sample.position.y) > (entrance - halfDepth) * 0.08
        )
          continue
        origin.y = grade + 0.085
        return { origin, yaw, plots, entrance }
      }
    }
  }
}

type Site = NonNullable<ReturnType<typeof findSite>>

// Blend the surveyed block into the existing grid. Height queries read this same buffer.
function gradeBlock(env: Environment, site: Site) {
  const { origin, yaw, plots } = site
  const { left, right, halfDepth } = plots
  const geometry = env.terrain!.mesh.geometry
  const positions = geometry.getAttribute('position')
  const inverse = yaw.clone().invert()
  const p = new THREE.Vector3()
  for (let i = 0; i < positions.count; i++) {
    p.fromBufferAttribute(positions, i).sub(origin)
    p.applyQuaternion(inverse)
    const outside = Math.max(left - p.x, p.x - right, Math.abs(p.z) - halfDepth)
    if (outside >= 32) continue
    const blend = THREE.MathUtils.smoothstep(outside, 17, 32)
    positions.setY(i, origin.y + THREE.MathUtils.lerp(-0.085, p.y, blend))
  }
  positions.needsUpdate = true
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
}

function buildBlock(
  env: Environment,
  site: Site,
  junction?: THREE.Vector3,
  mainRoad?: THREE.Vector3[][],
) {
  const { origin, yaw, plots, entrance } = site
  const { left, right, halfDepth } = plots
  gradeBlock(env, site)
  const group = new THREE.Group()
  group.name = plots.paddock
    ? 'InfieldPaddock'
    : plots.hotelSide
      ? 'HotelAndParking'
      : 'SpectatorAccess'
  group.position.copy(origin)
  group.quaternion.copy(yaw)
  const asphalt = new Kit()
  const paving = new Kit()
  const paint = 0xe3dfcf
  const roadMaterial = accessRoadMaterial(env.detail === 'low')
  addRoadsidePlots(group, plots, asphalt, paving, env)
  const point = new THREE.Vector3()
  const startZ = junction
    ? -junction.distanceTo(origin.clone().setY(junction.y))
    : roadStart
  const segments = Math.ceil((entrance - startZ) / 3)
  let start = startZ
  let y = junction ? junction.y - origin.y : 0
  for (let i = 1; i <= segments; i++) {
    const end = THREE.MathUtils.lerp(startZ, entrance, i / segments)
    let next = -Infinity
    for (const x of [-halfRoad, 0, halfRoad]) {
      point.set(x, 0, end).applyQuaternion(yaw).add(origin)
      next = Math.max(
        next,
        env.surfaceHeightAt(point.x, point.z, origin.y) - origin.y,
      )
    }
    next =
      Math.abs(end) <= halfDepth ? 0 : next + (i === segments ? 0.02 : 0.09)
    if (junction && startZ < -halfDepth) {
      next = THREE.MathUtils.lerp(
        junction.y - origin.y,
        next,
        THREE.MathUtils.smoothstep(end - startZ, 0, 14),
      )
    }
    // Shear the slab instead of rotating it: neighbouring end faces meet
    // exactly even where the slope changes at the verge.
    const gradient = (next - y) / (end - start)
    const slope = -Math.atan(gradient)
    const length = Math.hypot(end - start, next - y)
    const z = (start + end) / 2
    const first = asphalt.pos.length
    asphalt.box(roadWidth, 0.38, end - start, {
      y: (next + y) / 2 - 0.19,
      z,
      colour: streetColour,
    })
    for (let j = first; j < asphalt.pos.length; j += 3) {
      const fromJunction = asphalt.pos[j + 2] - startZ
      if (mainRoad) {
        const flare = 1 - THREE.MathUtils.smoothstep(fromJunction, 0, 14)
        asphalt.pos[j] *= 1 + flare * 0.18
      }
      asphalt.pos[j + 1] += gradient * (asphalt.pos[j + 2] - z)
      if (mainRoad && fromJunction < 14) {
        point
          .set(asphalt.pos[j], 0, asphalt.pos[j + 2])
          .applyQuaternion(yaw)
          .add(origin)
        const joinedHeight = roadHeightAt(mainRoad, point.x, point.z)
        const groundY = env.terrainHeightAt(point.x, point.z) + 0.06
        if (joinedHeight !== undefined) {
          // The box top and bottom share the same correction.
          const localTop = (next + y) / 2 + gradient * (asphalt.pos[j + 2] - z)
          const targetTop = Math.max(groundY, joinedHeight + 0.014)
          asphalt.pos[j + 1] += targetTop - origin.y - localTop
        }
      }
      if (asphalt.nrm[j + 1] === 1) {
        asphalt.nrm[j + 1] = Math.cos(slope)
        asphalt.nrm[j + 2] = Math.sin(slope)
      }
    }
    if (i % 2 === 0)
      paving.box(0.13, 0.014, length * 0.75, {
        y: (next + y) / 2 + 0.012,
        z,
        rx: slope,
        colour: paint,
      })
    start = end
    y = next
  }
  for (let i = 0; i < asphalt.pos.length; i += 3) {
    const uv = (i / 3) * 2
    point
      .set(asphalt.pos[i], 0, asphalt.pos[i + 2])
      .applyQuaternion(yaw)
      .add(origin)
    asphalt.uv[uv] = point.x / 4
    asphalt.uv[uv + 1] = point.z / 4
  }
  const pavingMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
  })
  const roads = new THREE.Mesh(asphalt.build(), roadMaterial)
  roads.receiveShadow = true
  const sidewalks = new THREE.Mesh(paving.build(), pavingMaterial)
  sidewalks.receiveShadow = true
  group.add(roads, sidewalks)
  env.group.add(group)
  group.updateMatrixWorld()
  const ends = junction
    ? []
    : addAccessStreets(env, group, roadMaterial, roadStart, plots)
  for (const [x, z, w, d] of [
    [(left + right) / 2, 0, right - left, 2 * halfDepth],
    [
      0,
      (entrance + startZ) / 2,
      roadWidth * (mainRoad ? 1.42 : 1),
      entrance - startZ,
    ],
  ]) {
    const bounds = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(x, 0, z),
      new THREE.Vector3(w, 1, d),
    )
    env.accessBounds.push(bounds.applyMatrix4(group.matrixWorld))
  }
  return ends
}

export interface ExteriorAccessPlan {
  site: Site
  main: THREE.Vector3[][]
  join: THREE.Vector3
}

export function planExteriorAccess(
  env: Environment,
): ExteriorAccessPlan | undefined {
  const rng = env.rngFor('access/exterior/plots')
  const side = rng() < 0.5 ? -1 : 1
  const roll = rng()
  const extra = roll < 0.2 ? 'hotel' : roll < 0.5 ? 'parking' : 'none'
  for (const sector of [0, 0.5, 0.25]) {
    const site =
      findSite(env, true, roadsidePlots(side, extra), sector) ??
      findSite(env, true, roadsidePlots(side, 'none'), sector)
    if (!site) continue
    const junction = new THREE.Vector3(0, 0, -site.plots.halfDepth - 42)
      .applyQuaternion(site.yaw)
      .add(site.origin)
    const tangent = new THREE.Vector3(1, 0, 0).applyQuaternion(site.yaw)
    const main = planExteriorRoad(env, junction, tangent)
    if (!main) continue
    const join = main.reduce((a, b) =>
      Math.hypot(a[1].x - junction.x, a[1].z - junction.z) <
      Math.hypot(b[1].x - junction.x, b[1].z - junction.z)
        ? a
        : b,
    )[1]
    if (Math.hypot(join.x - junction.x, join.z - junction.z) > 2) continue
    return { site, main, join }
  }
}

function buildInfieldAccess(env: Environment): void {
  const rng = env.rngFor('access/infield/plots')
  const side = rng() < 0.5 ? -1 : 1
  rng() // Preserve the plot sequence used for infield districts.
  const primaryPlots = roadsidePlots(side, 'none', { width: 72, depth: 44 })
  for (const sector of [0, 0.33, 0.67]) {
    const site =
      findSite(env, false, primaryPlots, sector) ??
      findSite(
        env,
        false,
        roadsidePlots(side, 'none', { width: 42, depth: 28 }),
        sector,
      )
    if (!site) continue
    const junction = new THREE.Vector3(0, 0, -site.plots.halfDepth - 38)
      .applyQuaternion(site.yaw)
      .add(site.origin)
    const tangent = new THREE.Vector3(1, 0, 0).applyQuaternion(site.yaw)
    const plan = planInfieldRoads(env, junction, tangent)
    if (!plan) continue
    env.infieldDevelopment.push(site.origin)
    buildBlock(env, site, plan.spine.junction, plan.spine.rows)
    buildInfieldRoads(env, plan, site)
    return
  }
  const occupied = env.infieldDevelopment
  const streetEnds: StreetEnd[][] = []
  const districts = THREE.MathUtils.clamp(
    Math.floor(env.circuit.length / 1600),
    1,
    3,
  )
  for (let i = 0; i < districts; i++) {
    const primary = i === 0
    const large = {
      width: (primary ? 85 : 60) + Math.floor(rng() * 4) * 6,
      depth: (primary ? 54 : 36) + Math.floor(rng() * 3) * 6,
    }
    const site =
      findSite(
        env,
        false,
        roadsidePlots(side, 'none', large),
        i / districts,
        occupied,
      ) ??
      findSite(
        env,
        false,
        roadsidePlots(side, 'none', { width: 55, depth: 38 }),
        i / districts,
        occupied,
      ) ??
      findSite(
        env,
        false,
        roadsidePlots(side, 'none', { width: 34, depth: 28 }),
        i / districts,
        occupied,
      )
    if (!site) continue
    occupied.push(site.origin)
    streetEnds.push(buildBlock(env, site))
  }
  connectAccessStreets(env, streetEnds, true)
}

export function addAccessRoads(
  env: Environment,
  prepared?: { plan: ExteriorAccessPlan | undefined },
): void {
  buildInfieldAccess(env)
  const exterior = prepared ? prepared.plan : planExteriorAccess(env)
  // Keep general roads/service facilities inside the infield, while still
  // placing the exterior district when it hosts the hotel (or as fallback).
  if (
    exterior &&
    (!env.infieldDevelopment.length || exterior.site.plots.hotelSide !== 0)
  ) {
    const { site, main, join } = exterior
    // Reserve the surveyed access before assigning lots along the main road.
    buildBlock(env, site, join, main)
    buildExteriorRoad(env, main, join)
    env.exteriorDevelopment.push({ origin: site.origin, yaw: site.yaw })
  }
  addStreetBuildings(env)
}
