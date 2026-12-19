import { createInstance, defineModel } from '../../../defineModel'
import type { ModelInfo, ModelInstance } from '../../../types'
import { createCarModel, type CarModel } from './chassis'
import { REFERENCE_TEAM } from './reference'
import type { Formula1Options } from './types'

/**
 * A car plus the handles a game needs to drive it.
 *
 * The root is the scene node; the car is the model itself - wheels, DRS flap,
 * body meshes and the local-space anchor points the cameras and the AI read.
 */
export interface Formula1Instance extends ModelInstance {
  car: CarModel
}

/**
 * Public model definition for the formula car.
 *
 * The car is physics driven, so the instance exposes the model next to the
 * shared instance contract: a consumer that only wants to look at the car
 * never touches the model handle.
 */
export function formula1Definition(info: ModelInfo) {
  return defineModel({
    ...info,
    create(options: Formula1Options = {}): Formula1Instance {
      const team = options.team ?? REFERENCE_TEAM
      const driver = options.driver ?? team.drivers[0]
      const car = createCarModel({ team, driver }, { detail: options.detail })
      const instance = createInstance(car.group, {
        origin: 'native',
        // The car own anchors are local-space points, not nodes, so they stay
        // on the model handle rather than in the shared contract.
        anchors: {},
        owned: (mesh) =>
          Array.isArray(mesh.material) ? mesh.material : [mesh.material],
      })
      return { ...instance, car }
    },
  })
}
