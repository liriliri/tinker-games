import { defineModel } from '../../defineModel'
import models from './models'
import { buildTrafficCar, type TrafficCarOptions } from './share/body'

/** Public model definition — importable on its own. */
export const stationWagon = defineModel({
  ...models.stationWagon,
  create: (options?: TrafficCarOptions) => buildTrafficCar('wagon', options),
})
