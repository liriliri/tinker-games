import { createInstance, defineModel } from '../../defineModel'
import { buildTank, TARGET_SPAN, tankTrackHalfWidth } from './buildTank'
import { TANK_KITS } from './tanks'
import { TANK_PALETTES, type TankPalette } from './palette'
import models from './models'

export { applyCamoMap, standardMaterial } from './camo'
export type { TankPalette } from './palette'

export interface TankOptions {
  palette?: TankPalette
  hullLength?: number
}

function tank(kind: keyof typeof models) {
  const length = TANK_KITS[kind].hull.l
  return defineModel({
    ...models[kind],
    palette: TANK_PALETTES[kind],
    trackHalfWidth: (hullLength = length) =>
      (tankTrackHalfWidth(kind) * hullLength) / TARGET_SPAN,
    create({ palette, hullLength = length }: TankOptions = {}) {
      if (!Number.isFinite(hullLength) || hullLength <= 0)
        throw new RangeError('Invalid hull length')
      const body = buildTank(kind, palette)
      const muzzle = body.getObjectByName('muzzle')!
      body.scale.setScalar(hullLength / TARGET_SPAN)
      return createInstance(body, {
        origin: 'native',
        anchors: { muzzle },
        owned: (mesh) => [mesh.material],
      })
    },
  })
}

export const m48a5 = tank('m48a5')
export const m46 = tank('m46')
export const m1a1 = tank('m1a1')
export const challenger2 = tank('challenger2')
