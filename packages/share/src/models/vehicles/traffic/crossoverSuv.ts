import { DETAIL_PARAMETERS } from '../../../lib/models/detail'
import { defineModel } from '../../defineModel'
import models from './models'
import { buildTrafficCar, type TrafficCarOptions } from './share/body'

/** Public model definition — importable on its own. */
export const crossoverSuv = defineModel({
  ...models.crossoverSuv,
  parameters: DETAIL_PARAMETERS,
  create: (options?: TrafficCarOptions) => buildTrafficCar('suv', options),
})
