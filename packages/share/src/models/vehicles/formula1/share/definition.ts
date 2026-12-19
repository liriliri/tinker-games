import { buildLiveryTexture } from './livery/texture'
import { createInstance, defineModel } from '../../../defineModel'
import type { ModelInfo, ModelInstance } from '../../../types'
import { createCarModel, type CarModel } from './buildCar'
import type {
  Formula1Options,
  CarEntry,
  FormulaKit,
  DetailLevel,
  Team,
} from './types'

export interface Formula1Instance extends ModelInstance {
  car: CarModel
}

export function formula1Definition(info: ModelInfo, kit: FormulaKit) {
  const showcase: Team = {
    ...kit.palette,
    id: kit.id,
    name: info.name,
    short: kit.id.toUpperCase(),
    metallic: 0.3,
    drivers: [
      {
        name: info.name.split(' ')[0].toUpperCase(),
        code: kit.id.toUpperCase(),
        number: kit.number,
      },
    ],
  }

  function createCar(
    entry: CarEntry,
    detail: DetailLevel,
    seat?: number,
    distant = false,
  ) {
    return createCarModel(entry, {
      chassis: kit,
      liveryTexture: buildLiveryTexture(entry.team, entry.driver, seat),
      detail,
      distant,
    })
  }

  return defineModel({
    ...info,
    createCar,
    create(options: Formula1Options = {}): Formula1Instance {
      const team = options.team ?? showcase
      const driver = options.driver ?? team.drivers[0]
      const car = createCar(
        { team, driver },
        options.detail ?? 'high',
        options.seat,
      )
      const instance = createInstance(car.group, {
        origin: 'native',
        anchors: { steeringWheel: car.driver.wheel },
        animation: {
          name: 'steering',
          sample(time) {
            car.setSteer(Math.sin(time * 1.25) * 0.22)
          },
        },
        owned: (mesh) =>
          Array.isArray(mesh.material) ? mesh.material : [mesh.material],
      })
      return { ...instance, car }
    },
  })
}
