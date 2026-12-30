import { makeLookLUT } from 'tinker-share/lib/textures/lookLut'

/**
 * Display grade. ACES already sits on the shoulder, so this LUT only shapes
 * contrast and colour: contrast/pivot keep the toe off the clip point, lift
 * opens the shadows the aerial haze leaves behind, and both tints stay close
 * to neutral so the daylight key does not read as a yellow cast.
 */
export const LOOK_OPTIONS = {
  contrast: 1.05,
  pivot: 0.42,
  shadowTint: [-0.004, 0.0, 0.012],
  highlightTint: [0.0, 0.0, 0.002],
  saturation: 1.04,
  lift: 0.01,
  toe: 0.022,
  shoulder: 0.05,
  highlightDesat: 0.3,
  highlightDesatPower: 5.0,
}

export const createGradeLut = () => makeLookLUT(32, LOOK_OPTIONS)
