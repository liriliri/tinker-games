import { makeLookLUT } from 'tinker-share/lib/textures/lookLut'

/**
 * Display grade. ACES already sits on the shoulder, so this LUT only shapes
 * contrast and colour: contrast/pivot keep the toe off the clip point, lift
 * opens the shadows the aerial haze leaves behind, and both tints stay close
 * to neutral so the daylight key does not read as a yellow cast.
 */
export const LOOK_OPTIONS = {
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

export const createGradeLut = () => makeLookLUT(32, LOOK_OPTIONS)
