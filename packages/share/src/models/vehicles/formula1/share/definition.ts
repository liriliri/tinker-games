import * as THREE from 'three'
import { buildLiveryTexture } from './livery/texture'
import { createInstance, defineModel } from '../../../defineModel'
import type { ModelInfo, ModelInstance } from '../../../types'
import { createCarModel, type CarModel } from './buildCar'
import { DEFAULT_DETAIL, DETAIL_PARAMETERS } from './types'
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

interface CreateCarOptions {
  driver?: boolean
  carbonWeave?: boolean
  highResolutionLivery?: boolean
  liveryTexture?: THREE.Texture | null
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
    opts?: CreateCarOptions,
  ) {
    return createCarModel(entry, {
      chassis: kit,
      liveryTexture:
        opts && 'liveryTexture' in opts
          ? opts.liveryTexture
          : buildLiveryTexture(
              entry.team,
              entry.driver,
              seat,
              opts?.highResolutionLivery,
            ),
      detail,
      distant,
      driver: opts?.driver,
      carbonWeave: opts?.carbonWeave,
    })
  }

  return defineModel({
    ...info,
    parameters: DETAIL_PARAMETERS,
    createCar,
    create(options: Formula1Options = {}): Formula1Instance {
      const team = options.team ?? showcase
      const driver = options.driver ?? team.drivers[0]
      const car = createCar(
        { team, driver },
        options.detail ?? DEFAULT_DETAIL,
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
        owned: () => [car],
      })
      return { ...instance, car }
    },
  })
}
