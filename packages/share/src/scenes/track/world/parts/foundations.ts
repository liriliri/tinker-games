import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import type { Environment } from '../environment'
import { instancedMesh } from '../environment/common'

/** Rectangular contact area in local coordinates, independent of roof overhangs. */
export interface Footprint {
  width: number
  depth: number
  x?: number
  z?: number
}

// Placement envelopes include canopies, loading platforms and attached fixtures.
export const SERVICE_BUILDING_FOOTPRINTS = {
  warehouse: { width: 28.6, depth: 18.4 },
  reception: { width: 18.6, depth: 20.4 },
  kiosk: { width: 8.2, depth: 6.8 },
  restroom: { width: 7.4, depth: 4.7 },
  camp: { width: 9, depth: 5.9 },
  booth: { width: 4.9, depth: 4.1 },
} satisfies Record<string, Footprint>

// Sample both the rendered terrain and the apron above it. A foundation must
// reach the lower mesh, but the visible grade determines whether the site is flat.
export function surveyPlot(
  env: Environment,
  origin: THREE.Vector3,
  yaw: THREE.Quaternion,
  footprint: Footprint,
  clearance: number,
  maxRise: number,
) {
  const { width, depth, x = 0, z = 0 } = footprint
  const cols = Math.max(4, Math.ceil(width / 3))
  const rows = Math.max(4, Math.ceil(depth / 3))
  const point = new THREE.Vector3()
  const ground = { height: 0, grass: 0, gravel: 0 }
  let top = -Infinity,
    low = Infinity,
    bottom = Infinity
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      point
        .set(x + width * (i / cols - 0.5), 0, z + depth * (j / rows - 0.5))
        .applyQuaternion(yaw)
        .add(origin)
      if (!env.isSiteClear(point.x, point.z, clearance)) return
      const near = env.circuit.nearest(point)
      env.sampleDrivingGround(near.s, near.lateral, ground)
      const terrain = env.terrainHeightAt(point.x, point.z)
      const surface = Math.max(terrain, ground.height)
      top = Math.max(top, surface)
      low = Math.min(low, surface)
      bottom = Math.min(bottom, terrain)
      if (top - low > maxRise) return
    }
  }
  return { top: top + 0.04, bottom: bottom - 0.3, surface: top }
}

export class Foundations {
  private matrices: THREE.Matrix4[] = []

  place(
    env: Environment,
    origin: THREE.Vector3,
    yaw: THREE.Quaternion,
    footprint: Footprint,
    clearance: number,
  ) {
    const { width, depth } = footprint
    const maxRise = Math.max(
      0.15,
      Math.min(0.5, Math.max(width, depth) * 0.045),
    )
    const site = surveyPlot(env, origin, yaw, footprint, clearance, maxRise)
    if (!site || site.top - site.bottom > 1) return false
    origin.y = site.top
    this.add(origin, yaw, footprint, site.bottom)
    return true
  }

  add(
    origin: THREE.Vector3,
    yaw: THREE.Quaternion,
    footprint: Footprint,
    bottom: number,
  ) {
    const { width, depth, x = 0, z = 0 } = footprint
    const centre = new THREE.Vector3(x, 0, z).applyQuaternion(yaw).add(origin)
    centre.y = (origin.y + bottom) / 2
    this.matrices.push(
      new THREE.Matrix4().compose(
        centre,
        yaw,
        new THREE.Vector3(width, origin.y - bottom, depth),
      ),
    )
  }

  attach(group: THREE.Group) {
    if (!this.matrices.length) return
    const geo = assets.geometry(
      'env/furnitureFoundation',
      () => new THREE.BoxGeometry(1, 1, 1),
    )
    const material = assets.material(
      'env/furnitureFoundation',
      () =>
        new THREE.MeshStandardMaterial({ color: 0x91938c, roughness: 0.94 }),
    )
    group.add(
      instancedMesh(geo, material, this.matrices, {
        name: group.name + 'Foundations',
        castShadow: true,
        receiveShadow: true,
      }),
    )
  }
}
