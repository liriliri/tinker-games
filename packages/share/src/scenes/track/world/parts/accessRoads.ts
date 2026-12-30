import * as THREE from 'three'
import { Kit } from 'tinker-share/lib/models/kit'
import type { Environment } from '../environment'
import { pitDepth, pitTaper } from './pitlane'
import {
  addRoadsidePlots,
  crossStreet,
  halfRoad,
  hotelStreet,
  parkingStreet,
} from './parking'

const roadWidth = halfRoad * 2
const halfDepth = crossStreet + halfRoad
const up = new THREE.Vector3(0, 1, 0)

function findSite(env: Environment, exterior: boolean) {
  const c = env.circuit
  const left = exterior ? hotelStreet : 0
  const probe = new THREE.Vector3()
  for (const setback of exterior ? [138, 156, 168] : [75, 96, 114]) {
    for (let distance = 0; distance < c.length; distance += 32) {
      const s = c.wrapS(360 + distance)
      if (pitDepth(s, c.length) > -pitTaper) continue
      const i = c.sampleIndex(s)
      const sample = c.samples[i]
      if (Math.abs(sample.curvature) > 0.009) continue
      for (const side of [-1, 1]) {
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
        if (env.infield(origin.x, origin.z) === exterior) continue
        const point = (x: number, z: number) =>
          probe.set(x, 0, z).applyQuaternion(yaw).add(origin)
        const entrance = setback - env.corr.barrier[ix] - 6
        if (entrance < halfDepth + 24) continue
        let clear = true
        for (let z = halfDepth; z < entrance; z += 4) {
          const p = point(0, z)
          if (!env.isSiteClear(p.x, p.z, 5)) {
            clear = false
            break
          }
        }
        if (!clear) continue
        if (exterior) {
          const h = point(hotelStreet / 2, 0)
          if (
            c.samples.some(
              ({ position }) =>
                (position.x - h.x) ** 2 + (position.z - h.z) ** 2 < 131 ** 2,
            )
          )
            continue
        }
        let low = Infinity,
          high = -Infinity
        for (let x = left - 5; x <= parkingStreet + 6 && clear; x += 5) {
          for (let z = -23; z <= 23; z += 5) {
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
        return { origin, yaw, left, entrance }
      }
    }
  }
}

type Site = NonNullable<ReturnType<typeof findSite>>

// Blend the surveyed block into the existing grid. Height queries read this same buffer.
function gradeBlock(env: Environment, site: Site) {
  const { origin, yaw, left } = site
  const geometry = env.terrain!.mesh.geometry
  const positions = geometry.getAttribute('position')
  const inverse = yaw.clone().invert()
  const p = new THREE.Vector3()
  for (let i = 0; i < positions.count; i++) {
    p.fromBufferAttribute(positions, i).sub(origin)
    if (Math.abs(p.x) > 100 || Math.abs(p.z) > 100) continue
    p.applyQuaternion(inverse)
    const outside = Math.max(
      left - p.x,
      p.x - parkingStreet,
      Math.abs(p.z) - crossStreet,
    )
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
  material: THREE.Material | THREE.Material[],
) {
  const { origin, yaw, left, entrance } = site
  const exterior = left < 0
  gradeBlock(env, site)
  const group = new THREE.Group()
  group.name = exterior ? 'HotelDistrict' : 'InfieldParking'
  group.position.copy(origin)
  group.quaternion.copy(yaw)
  const asphalt = new Kit()
  const paving = new Kit()
  const paint = 0xe3dfcf
  const width = parkingStreet - left + roadWidth
  const centre = (parkingStreet + left) / 2
  for (const side of [-1, 1]) {
    const z = side * crossStreet
    asphalt.box(width, 0.24, roadWidth, { x: centre, y: -0.12, z })
    for (let x = left + 7; x < parkingStreet - 5; x += 6) {
      if (Math.abs(x) < 6) continue
      paving.box(2.6, 0.012, 0.13, { x, y: 0.009, z, colour: paint })
    }
    const spans =
      side < 0
        ? [[centre, width]]
        : [[parkingStreet / 2 + halfRoad, parkingStreet]]
    if (side > 0 && exterior) spans.push([left / 2 - halfRoad, -left])
    for (const [x, span] of spans)
      paving.box(span, 0.3, 1.55, {
        x,
        y: -0.045,
        z: side * (halfDepth + 0.775),
        colour: 0xb9b8ad,
      })
  }
  for (const x of exterior ? [left, 0, parkingStreet] : [0, parkingStreet]) {
    asphalt.box(roadWidth, 0.24, 2 * (crossStreet - halfRoad), { x, y: -0.12 })
    for (const z of [-10, -5, 5, 10])
      paving.box(0.13, 0.012, 2.5, { x, y: 0.009, z, colour: paint })
  }
  // Crossing at the hotel entrance and lighting along the outer pavements.
  if (exterior) {
    for (let i = -4; i <= 4; i++) {
      paving.box(0.43, 0.018, 3.1, {
        x: i * 0.75,
        y: 0.019,
        z: 7,
        colour: paint,
      })
    }
  }
  for (const x of [left + 6, parkingStreet - 6]) {
    for (const sign of [-1, 1]) {
      const z = sign * (halfDepth + 0.8)
      paving.cyl(0.09, 5.6, 8, { x, y: 2.85, z, colour: 0x48525a })
      paving.box(0.18, 0.14, 1.65, {
        x,
        y: 5.62,
        z: z - sign * 0.77,
        colour: 0x48525a,
      })
      paving.box(0.47, 0.12, 0.88, {
        x,
        y: 5.52,
        z: z - sign * 1.48,
        colour: 0xe6e1d0,
      })
    }
  }
  addRoadsidePlots(group, exterior, paving, env)
  const point = new THREE.Vector3()
  const segments = Math.ceil((entrance - halfDepth) / 3)
  let start = halfDepth
  let y = 0
  for (let i = 1; i <= segments; i++) {
    const end = THREE.MathUtils.lerp(halfDepth, entrance, i / segments)
    let next = -Infinity
    for (const x of [-halfRoad, 0, halfRoad]) {
      point.set(x, 0, end).applyQuaternion(yaw).add(origin)
      next = Math.max(
        next,
        env.surfaceHeightAt(point.x, point.z, origin.y) - origin.y,
      )
    }
    next += i === segments ? 0.02 : 0.09
    // Shear the slab instead of rotating it: neighbouring end faces meet
    // exactly even where the slope changes at the verge.
    const gradient = (next - y) / (end - start)
    const slope = -Math.atan(gradient)
    const length = Math.hypot(end - start, next - y)
    const z = (start + end) / 2
    const first = asphalt.pos.length
    asphalt.box(roadWidth, 0.38, end - start, { y: (next + y) / 2 - 0.19, z })
    for (let j = first; j < asphalt.pos.length; j += 3) {
      asphalt.pos[j + 1] += gradient * (asphalt.pos[j + 2] - z)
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
    asphalt.uv[uv] = asphalt.pos[i] / 4
    asphalt.uv[uv + 1] = asphalt.pos[i + 2] / 4
  }
  const roads = new THREE.Mesh(asphalt.build(), material)
  roads.receiveShadow = true
  const sidewalks = new THREE.Mesh(
    paving.build(),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    }),
  )
  sidewalks.receiveShadow = true
  group.add(roads, sidewalks)
  env.group.add(group)
  group.updateMatrixWorld()
  for (const [x, z, w, d] of [
    [centre, 0, width, 2 * halfDepth + 4],
    [0, (entrance + halfDepth) / 2, roadWidth, entrance - halfDepth],
  ]) {
    const bounds = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(x, 0, z),
      new THREE.Vector3(w, 1, d),
    )
    env.accessBounds.push(bounds.applyMatrix4(group.matrixWorld))
  }
}

export function addAccessRoads(
  env: Environment,
  material: THREE.Material | THREE.Material[],
) {
  for (const exterior of [true, false]) {
    const site = findSite(env, exterior)
    if (site) buildBlock(env, site, material)
  }
}
