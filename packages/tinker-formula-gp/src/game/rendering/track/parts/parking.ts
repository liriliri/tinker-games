import * as THREE from 'three'
import {
  parkingLot,
  parkingFootprint,
} from 'tinker-share/models/environments/trackside/parkingLot'
import type { Environment } from '../environment'
import { pitDepth, pitTaper } from './pitlane'
import { Foundations, surveyPlot } from './foundations'

function findParkingSite(env: Environment, infield: boolean) {
  const c = env.circuit
  // Look for a visible pad just beyond the service road, away from pit buildings.
  for (let distance = 0; distance < c.length; distance += 18) {
    const s = c.wrapS(185 + distance)
    const sm = c.sampleAt(s)
    if (Math.abs(sm.curvature) > 0.006) continue
    for (const side of [1, -1]) {
      if (side < 0 && pitDepth(s, c.length) > -pitTaper) continue
      const outward = sm.right.clone().setY(0).normalize().multiplyScalar(side)
      const edge = env._outerBarrierWidth(c.sampleIndex(s), side)
      if (edge > 32) continue
      const yaw = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        Math.atan2(-outward.x, -outward.z),
      )
      for (const offset of [21, 25, 30]) {
        const origin = sm.position
          .clone()
          .addScaledVector(outward, edge + offset)
        if (env.infield(origin.x, origin.z) !== infield) continue
        const site = surveyPlot(env, origin, yaw, parkingFootprint, 11, 0.65)
        if (
          !site ||
          site.top - site.bottom > 1.2 ||
          site.top < sm.position.y - 1.5
        )
          continue
        origin.y = site.top
        return { origin, yaw, bottom: site.bottom }
      }
    }
  }
}

export function addParkingLot(env: Environment, group: THREE.Group) {
  const site = findParkingSite(env, true) ?? findParkingSite(env, false)
  if (!site) return
  const { origin, yaw, bottom } = site
  const foundations = new Foundations()
  foundations.add(origin, yaw, parkingFootprint, bottom)
  const lot = parkingLot.create()
  lot.root.name = 'SpectatorParking'
  lot.root.position.copy(origin)
  lot.root.quaternion.copy(yaw)
  group.add(lot.root)
  const base = new THREE.Group()
  base.name = 'Parking'
  foundations.attach(base)
  group.add(base)
  env.parkingBounds = new THREE.Box3().setFromObject(base)
}
