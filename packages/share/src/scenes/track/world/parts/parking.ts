import * as THREE from 'three'
import {
  parkingLot,
  parkingFootprint,
} from 'tinker-share/models/environments/trackside/parkingLot'
import {
  hotel,
  hotelFootprint,
  hotelKindCount,
  hotelPaletteCount,
} from 'tinker-share/models/environments/city/hotel'
import type { Environment } from '../environment'
import { setSceneryLevels } from '../sceneryLod'
import { Kit } from 'tinker-share/lib/models/kit'

export const halfRoad = 3.5
export const parkingStreet = parkingFootprint.width + 2 * halfRoad
export const hotelStreet = -(hotelFootprint.width + 2 * halfRoad + 6)
export const crossStreet = 17

/** Each block faces the same cross street. The car park has open ends along X. */
export function addRoadsidePlots(
  group: THREE.Group,
  exterior: boolean,
  paving: Kit,
  env: Environment,
) {
  const lot = parkingLot.create().root
  lot.name = 'SpectatorParking'
  lot.position.set(parkingStreet / 2, -0.12, 0)
  group.add(lot)
  for (const side of [-1, 1]) {
    const depth = crossStreet - halfRoad - parkingFootprint.depth / 2
    paving.box(parkingFootprint.width, 0.29, depth, {
      x: parkingStreet / 2,
      y: -0.025,
      z: (side * (parkingFootprint.depth + depth)) / 2,
      colour: 0xbabbb4,
    })
  }
  if (!exterior) return
  const hotelSeed = env.seedFor('hotel')
  const options = {
    kind: hotelSeed % hotelKindCount,
    palette: (hotelSeed >>> 16) % hotelPaletteCount,
  }
  const building = hotel.create({ ...options, detail: env.detail }).root
  if (env.detail !== 'low') {
    const near = building.children[0] as THREE.Mesh
    const geometries = [near.geometry]
    const distances = []
    // Respect the selected quality ceiling, including in reflections.
    if (env.detail === 'high') {
      const medium = hotel.create({ ...options, detail: 'medium' }).root
        .children[0] as THREE.Mesh
      geometries.push(medium.geometry)
      distances.push(90)
    }
    const far = hotel.create({ ...options, detail: 'low' }).root
      .children[0] as THREE.Mesh
    geometries.push(far.geometry)
    distances.push(240)
    setSceneryLevels(near, { distances, geometries, level: 0 })
  }
  building.name = 'CircuitHotel'
  building.position.set(hotelStreet / 2, 0.14, 0)
  group.add(building)
  paving.box(-hotelStreet - 2 * halfRoad, 0.32, 2 * (crossStreet - halfRoad), {
    x: hotelStreet / 2,
    y: -0.02,
    colour: 0xcac5b9,
  })
}
