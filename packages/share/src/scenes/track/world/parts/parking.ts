import * as THREE from 'three'
import {
  parkingLot,
  parkingFootprint,
} from 'tinker-share/models/environments/trackside/parkingLot'
import {
  hotel,
  hotelFootprint,
} from 'tinker-share/models/environments/city/hotel'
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
  const building = hotel.create().root
  building.name = 'CircuitHotel'
  building.position.set(hotelStreet / 2, 0.14, 0)
  group.add(building)
  paving.box(-hotelStreet - 2 * halfRoad, 0.32, 2 * (crossStreet - halfRoad), {
    x: hotelStreet / 2,
    y: -0.02,
    colour: 0xcac5b9,
  })
}
