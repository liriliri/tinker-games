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

function addPaddock(
  paving: Kit,
  { width, depth, side }: { width: number; depth: number; side: number },
) {
  const centre = side * (halfRoad + width / 2)
  paving.box(width, 0.24, depth, { x: centre, y: -0.12, colour: 0xaaa59a })
  const columns = Math.ceil(width / 7)
  const rows = Math.ceil(depth / 7)
  const panelWidth = width / columns
  const panelDepth = depth / rows
  const tones = [0xc2bfb5, 0xc9c6bd, 0xbab8ae, 0xc4c1b7]
  for (let row = 0; row < rows; row++) {
    const z = (row + 0.5) * panelDepth - depth / 2
    for (let column = 0; column < columns; column++) {
      paving.box(panelWidth - 0.035, 0.025, panelDepth - 0.035, {
        x: centre + (column + 0.5) * panelWidth - width / 2,
        y: 0.0125,
        z,
        colour: tones[(row * 7 + column * 5 + row * column) % tones.length],
      })
    }
  }

  // Leave a central drive aisle and room to turn at the far end.
  const bayStart = 4
  const bays = Math.floor((width - bayStart - 7) / 4.5)
  const bayWidth = 4.5
  const bayDepth = depth / 2 - 7
  const paint = 0xe9e7de
  for (const sign of [-1, 1]) {
    const z = sign * (4.5 + bayDepth / 2)
    for (let i = 0; i <= bays; i++) {
      paving.box(0.13, 0.009, bayDepth, {
        x: side * (halfRoad + bayStart + i * bayWidth),
        y: 0.031,
        z,
        colour: paint,
      })
    }
    paving.box(bays * bayWidth, 0.009, 0.13, {
      x: side * (halfRoad + bayStart + (bays * bayWidth) / 2),
      y: 0.031,
      z: sign * 4.5,
      colour: paint,
    })
    // A continuous pedestrian strip runs behind each row of service bays.
    paving.box(width - 2, 0.014, 1.65, {
      x: centre,
      y: 0.033,
      z: sign * (depth / 2 - 1.25),
      colour: 0x85877e,
    })
  }
  for (let i = -4; i <= 4; i++) {
    paving.box(1.8, 0.009, 0.42, {
      x: side * (halfRoad + 2.3),
      y: 0.031,
      z: i * 0.92,
      colour: paint,
    })
  }
}

export function addRoadsidePlots(
  group: THREE.Group,
  plots: ReturnType<typeof roadsidePlots>,
  asphalt: Kit,
  paving: Kit,
  env: Environment,
) {
  if (plots.paddock) addPaddock(paving, plots.paddock)
  for (const side of plots.parkingSides) {
    const lot = parkingLot.create().root
    lot.name = 'SpectatorParking'
    lot.position.set(
      side * (halfRoad + parkingGap + parkingFootprint.width / 2),
      -0.12,
      0,
    )
    group.add(lot)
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
