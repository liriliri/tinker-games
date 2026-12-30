import type { ConcreteOptions } from 'tinker-share/textures/road/concrete'
import type { AsphaltOptions } from 'tinker-share/textures/road/asphalt'
export { trackKerbs } from 'tinker-share/textures/road/kerbStripe'
import { negativeKerb } from 'tinker-share/textures/road/kerbStripe'
import { controlKnitOptions } from 'tinker-share/models/vehicles/formula1'

export const trackAsphalt = {
  race: { size: 2048, wear: 0.24, coarse: 2.1, key: 'track/asphalt-race' },
  pit: { wear: 0.2, key: 'pit' },
  runoff: { wear: 0.75, key: 'runoff' },
  service: { size: 512, wear: 0.95, coarse: 0.8, key: 'service' },
} satisfies Record<string, AsphaltOptions>

export const serviceRoadConcrete = {
  size: 512,
  finish: 'pavement',
} satisfies ConcreteOptions

export const surfaceOptions = {
  city: { stain: 0.4, key: 'city' },
  negativeKerb,
  lines: { size: 512, wear: 0.58, edgeDirt: 1, key: 'track/line-worn' },
  cockpitKnit: controlKnitOptions,
}
