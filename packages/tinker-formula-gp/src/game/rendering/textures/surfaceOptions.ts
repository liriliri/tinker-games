import type { AsphaltOptions } from 'tinker-share/textures/road/asphalt'
import type { KerbStripeOptions } from 'tinker-share/textures/road/kerbStripe'
import { makeLookLUT } from 'tinker-share/lib/textures/lookLut'
import { controlKnitOptions } from 'tinker-share/models/vehicles/formula1'

export const trackAsphalt = {
  race: { size: 2048, wear: 0.24, coarse: 2.1, key: 'track/asphalt-race' },
  pit: { wear: 0.2, key: 'pit' },
  runoff: { wear: 0.75, key: 'runoff' },
  service: { wear: 0.95, coarse: 0.8, key: 'service' },
} satisfies Record<string, AsphaltOptions>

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
  astro: { size: 512, dry: 0.02, key: 'track/astro' },
  city: { stain: 0.4, key: 'city' },
  negativeKerb: { size: 512, stain: 0.6, key: 'track/neg-concrete' },
  lines: { size: 512, wear: 0.58, edgeDirt: 1, key: 'track/line-worn' },
  cockpitKnit: controlKnitOptions,
}

/**
 * Display grade. ACES already sits on the shoulder, so this LUT only shapes
 * contrast and colour: contrast/pivot keep the toe off the clip point, lift
 * opens the shadows the aerial haze leaves behind, and both tints stay close
 * to neutral so the daylight key does not read as a yellow cast.
 */
export const lookOptions = {
  contrast: 1.1,
  pivot: 0.45,
  shadowTint: [-0.01, 0.0, 0.018],
  highlightTint: [0.004, 0.001, -0.004],
  saturation: 1.02,
  lift: 0.016,
  toe: 0.08,
  shoulder: 0.12,
  highlightDesat: 0.3,
  highlightDesatPower: 6.0,
}

export const createGradeLut = () => makeLookLUT(32, lookOptions)
