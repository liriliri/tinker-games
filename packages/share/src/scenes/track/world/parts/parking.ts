import * as THREE from 'three'
import {
  parkingLot,
  parkingFootprint,
} from 'tinker-share/models/environments/city/parkingLot'
import {
  hotel,
  hotelFootprint,
  hotelKindCount,
  hotelPaletteCount,
} from 'tinker-share/models/environments/buildings/hotel'
import type { Environment } from '../environment'
import { setSceneryLevels } from '../sceneryLod'
import { streetColour } from './accessStreets'
import { Kit } from 'tinker-share/lib/models/kit'

export const halfRoad = 3.5
const parkingGap = 6
const hotelPadWidth = hotelFootprint.width + 6
export const plotHalfDepth =
  Math.max(parkingFootprint.depth, hotelFootprint.depth + 4) / 2

export function roadsidePlots(
  primarySide: number,
  extra: 'hotel' | 'parking' | 'none',
  paddock?: { width: number; depth: number },
) {
  const parkingSides = paddock
    ? []
    : extra === 'parking'
      ? [primarySide, -primarySide]
      : [primarySide]
  const edge = (side: number) =>
    halfRoad +
    (parkingSides.includes(side)
      ? parkingGap + parkingFootprint.width
      : paddock && side === primarySide
        ? paddock.width
        : extra === 'hotel'
          ? hotelPadWidth
          : 0)
  return {
    parkingSides,
    paddock: paddock && { ...paddock, side: primarySide },
    halfDepth: paddock ? paddock.depth / 2 : plotHalfDepth,
    hotelSide: extra === 'hotel' ? -primarySide : 0,
    left: -edge(-1),
    right: edge(1),
  }
}

function addParkingLot(
  group: THREE.Group,
  side: number,
  detail: 'high' | 'low',
  footprint = parkingFootprint,
  gap = 0,
) {
  const lot = parkingLot.create({ ...footprint, detail }).root
  lot.name = 'SpectatorParking'
  lot.position.set(side * (halfRoad + gap + footprint.width / 2), -0.12, 0)
  group.add(lot)
}

export function addRoadsidePlots(
  group: THREE.Group,
  plots: ReturnType<typeof roadsidePlots>,
  asphalt: Kit,
  paving: Kit,
  env: Environment,
) {
  const lotDetail = env.detail === 'low' ? 'low' : 'high'
  if (plots.paddock)
    addParkingLot(group, plots.paddock.side, lotDetail, plots.paddock)
  for (const side of plots.parkingSides) {
    addParkingLot(group, side, lotDetail, parkingFootprint, parkingGap)
    asphalt.box(parkingGap, 0.24, 6, {
      x: side * (halfRoad + parkingGap / 2),
      colour: streetColour,
      y: -0.12,
    })
  }
  if (!plots.hotelSide) return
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
  const hotelX = plots.hotelSide * (halfRoad + hotelPadWidth / 2)
  building.position.set(hotelX, 0.14, 0)
  group.add(building)
  paving.box(hotelPadWidth, 0.32, 2 * plotHalfDepth, {
    x: hotelX,
    y: -0.02,
    colour: 0xcac5b9,
  })
}
