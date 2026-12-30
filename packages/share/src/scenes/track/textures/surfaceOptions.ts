import type { ConcreteOptions } from 'tinker-share/textures/road/concrete'
import type { AsphaltOptions } from 'tinker-share/textures/road/asphalt'
import type { KerbStripeOptions } from 'tinker-share/textures/road/kerbStripe'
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

export const trackKerbs = {
  flat: {
    size: 512,
    blocks: 6,
    ribs: 0,
    bands: false,
    ribCycles: 44,
    key: 'track/kerb-f1',
  },
  sausage: {
    size: 256,
    blocks: 3,
    ribs: 0,
    a: [0.78, 0.55, 0.04],
    c: [0.1, 0.1, 0.1],
    key: 'track/kerb-sausage',
  },
} satisfies Record<string, KerbStripeOptions>

export const surfaceOptions = {
  city: { stain: 0.4, key: 'city' },
  negativeKerb: { size: 512, stain: 0.6, key: 'track/neg-concrete' },
  lines: { size: 512, wear: 0.58, edgeDirt: 1, key: 'track/line-worn' },
  cockpitKnit: controlKnitOptions,
}
