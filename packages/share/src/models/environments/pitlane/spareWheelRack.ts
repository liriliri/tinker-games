import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import {
  buildBandGeometry,
  buildLowRimGeometry,
  buildRimBarrelGeometry,
  buildRimFlangeGeometry,
  buildTyreGeometry,
  buildWheelCoverGeometry,
} from '../../vehicles/formula1/share/wheels/geometry'
import {
  TYRE_HALF_WIDTH_FRONT,
  TYRE_HALF_WIDTH_REAR,
  TYRE_RADIUS,
} from '../../vehicles/formula1/share/wheels/tyre'
import { applyInstanceMaskTint } from '../share/materials'
import models from './models'

type WheelRackDetail = 'high' | 'low'

export function spareWheelRackGeometry(
  detail: WheelRackDetail,
): THREE.BufferGeometry {
  const k = new Kit()
  const high = detail === 'high'
  for (const [z, halfWidth] of [
    [0.22, TYRE_HALF_WIDTH_FRONT],
    [-0.22, TYRE_HALF_WIDTH_REAR],
  ]) {
    const tyre = buildTyreGeometry(halfWidth, detail)
    const band = buildBandGeometry(halfWidth, detail)
    const barrel = high
      ? buildRimBarrelGeometry(halfWidth, true, false)
      : buildLowRimGeometry(halfWidth)
    const cover = high ? buildWheelCoverGeometry(halfWidth) : null
    const flange = high ? buildRimFlangeGeometry(halfWidth) : null
    const y = TYRE_RADIUS + 0.03
    const outward = (-Math.sign(z) * Math.PI) / 2
    for (const x of [-0.37, 0.37]) {
      const placement = { x, y, z, ry: outward }
      k.add(tyre, { ...placement, colour: 0x252629 })
      k.add(barrel, { ...placement, colour: 0x535960 })
      if (cover && flange) {
        k.add(cover, { ...placement, colour: 0x535960 })
        k.add(flange, { ...placement, colour: 0x8c9298 })
      }
      for (const side of [-1, 1]) {
        k.add(band, {
          ...placement,
          ry: (-side * Math.PI) / 2,
          colour: 0xffffff,
          mask: 1,
        })
      }
    }
    tyre.dispose()
    band.dispose()
    barrel.dispose()
    cover?.dispose()
    flange?.dispose()
  }
  for (const z of [-0.32, 0, 0.32]) {
    k.box(1.52, 0.045, 0.055, { y: 0.0225, z, colour: 0x666c73 })
  }
  for (const x of [-0.71, 0.71]) {
    k.box(0.055, 0.045, 0.88, { x, y: 0.0225, colour: 0x666c73 })
  }
  return k.build()
}

export function spareWheelRackMaterial(): THREE.Material {
  return applyInstanceMaskTint(
    new THREE.MeshStandardMaterial({ roughness: 0.76, envMapIntensity: 0.65 }),
    'aCompound',
    'pit-spare-wheel-rack',
  )
}

export const spareWheelRack = defineProp<{ detail?: WheelRackDetail }>(
  models.spareWheelRack,
  {
    parameters: {
      detail: {
        label: 'Detail',
        initial: 'High',
        choices: { High: 'high', Low: 'low' },
      },
    },
    geometryKey: ({ detail = 'high' }) => 'env/spareWheelRack/' + detail,
    materialKey: 'env/spareWheelRack',
    build: ({ detail = 'high' }) => spareWheelRackGeometry(detail),
    surface: spareWheelRackMaterial,
    tint: { attribute: 'aCompound', colour: 0xd8c33a },
  },
)
