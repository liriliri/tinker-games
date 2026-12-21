import { createInstance, defineModel } from '../../../defineModel'
import type { ModelInfo } from '../../../types'
import { buildTank, TARGET_SPAN, tankTrackHalfWidth } from './buildTank'
import type { TankKitSpec, TankOptions } from './types'

/**
 * Public model definition for one tank kit.
 *
 * The definition is self-contained: a single model can be imported on its own
 * without pulling in the rest of the family.
 */
export function tankDefinition(info: ModelInfo, kit: TankKitSpec) {
  const length = kit.hull.l
  return defineModel({
    ...info,
    palette: kit.palette,
    parameters: {
      hullLength: {
        label: 'Hull length (m)',
        initial: length,
        min: 1,
        max: 15,
        step: 0.01,
      },
    },
    trackHalfWidth: (hullLength = length) =>
      (tankTrackHalfWidth(kit) * hullLength) / TARGET_SPAN,
    create({ palette, hullLength = length }: TankOptions = {}) {
      if (!Number.isFinite(hullLength) || hullLength <= 0)
        throw new RangeError('Invalid hull length')
      const body = buildTank(kit, palette)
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
