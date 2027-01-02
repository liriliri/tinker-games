import * as THREE from 'three'
import { Kit } from 'tinker-share/lib/models/kit'
import type { Environment } from '../environment'
import type { AccessSitePlacement } from '../../types'
import {
  addAccessStreets,
  addStreetBuildings,
  streetColour,
} from './accessStreets'
import {
  accessRoadMaterial,
  buildExteriorRoad,
  planExteriorRoad,
  roadHeightAt,
} from './exteriorRoad'
import { buildInfieldRoads, planInfieldRoads } from './infieldRoads'
import { addRoadsidePlots, halfRoad, roadsidePlots } from './parking'

const roadWidth = halfRoad * 2
const roadStart = -halfRoad
const up = new THREE.Vector3(0, 1, 0)

interface Site {
  origin: THREE.Vector3
  yaw: THREE.Quaternion
  plots: ReturnType<typeof roadsidePlots>
  entrance: number
}

function resolveSite(
  env: Environment,
  spec: AccessSitePlacement,
): Site | undefined {
  const c = env.circuit
  const s = c.wrapS(spec.s)
  const i = c.sampleIndex(s)
  const sample = c.samples[i]
  const side = spec.side
  const plots = roadsidePlots(
    spec.plotSide ?? side,
    spec.extra ?? 'none',
    spec.paddock,
  )
  const { left, right, halfDepth } = plots
  const outward = sample.right
    .clone()
    .setY(0)
    .normalize()
    .multiplyScalar(side)
  const yaw = new THREE.Quaternion().setFromAxisAngle(
    up,
    Math.atan2(-outward.x, -outward.z),
  )
  const origin = sample.position.clone().addScaledVector(outward, spec.setback)
  const ix = env._ci(i, side)
  const entrance = spec.setback - env.corr.barrier[ix] - 7.9
  if (entrance < halfDepth + 8) return
  const probe = new THREE.Vector3()
  const point = (x: number, z: number) =>
    probe.set(x, 0, z).applyQuaternion(yaw).add(origin)
  const columns = Math.ceil((right - left + 10) / 8)
  const rows = Math.ceil((2 * halfDepth + 10) / 8)
  let low = Infinity,
    high = -Infinity
  for (let column = 0; column <= columns; column++) {
    const x = THREE.MathUtils.lerp(left - 5, right + 5, column / columns)
    for (let row = 0; row <= rows; row++) {
      const z = THREE.MathUtils.lerp(-halfDepth - 5, halfDepth + 5, row / rows)
      const p = point(x, z)
      const y = env.terrainHeightAt(p.x, p.z)
      low = Math.min(low, y)
      high = Math.max(high, y)
    }
  }
  origin.y = (high + low) / 2 + 0.085
  return { origin, yaw, plots, entrance }
}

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
  const spec = env.circuit.track?.accessSites?.find(
    (item) => item.role === 'exterior',
  )
  if (!spec) return
  const site = resolveSite(env, spec)
  if (!site) return
  const junction = new THREE.Vector3(0, 0, -site.plots.halfDepth - 42)
    .applyQuaternion(site.yaw)
    .add(site.origin)
  const tangent = new THREE.Vector3(1, 0, 0).applyQuaternion(site.yaw)
  const main = planExteriorRoad(env, junction, tangent)
  if (!main) return
  const join = main.reduce((a, b) =>
    Math.hypot(a[1].x - junction.x, a[1].z - junction.z) <
    Math.hypot(b[1].x - junction.x, b[1].z - junction.z)
      ? a
      : b,
  )[1]
  return { site, main, join }
}

function buildInfieldAccess(env: Environment): void {
  const spec = env.circuit.track?.accessSites?.find(
    (item) => item.role === 'infield',
  )
  if (!spec) return
  const site = resolveSite(env, spec)
  if (!site) return
  const junction = new THREE.Vector3(0, 0, -site.plots.halfDepth - 38)
    .applyQuaternion(site.yaw)
    .add(site.origin)
  const tangent = new THREE.Vector3(1, 0, 0).applyQuaternion(site.yaw)
  const plan = planInfieldRoads(env, junction, tangent)
  env.infieldDevelopment.push(site.origin)
  if (!plan) {
    buildBlock(env, site)
    return
  }
  buildBlock(env, site, plan.spine.junction, plan.spine.rows)
  buildInfieldRoads(env, plan, site)
}

export function addAccessRoads(
  env: Environment,
  prepared?: { plan: ExteriorAccessPlan | undefined },
): void {
  buildInfieldAccess(env)
  const exterior = prepared ? prepared.plan : planExteriorAccess(env)
  if (exterior) {
    const { site, main, join } = exterior
    buildBlock(env, site, join, main)
    buildExteriorRoad(env, main, join)
    env.exteriorDevelopment.push({ origin: site.origin, yaw: site.yaw })
  }
  addStreetBuildings(env)
}
