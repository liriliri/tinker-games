/** Outward offset and height, in metres, for the track-facing Armco skin. */
export const ARMCO_PROFILE: readonly (readonly [number, number])[] = [
  [0.27, 0],
  [0.27, 0.19],
  [0.13, 0.22],
  ...Array.from({ length: 3 }, (_, tier) => {
    const base = 0.3 + tier * 0.29
    return [
      [0.11, base - 0.02],
      [0.02, base + 0.03],
      [0.05, base + 0.12],
      [0.02, base + 0.21],
      [0.11, base + 0.26],
    ] as const
  }).flat(),
  [0.11, 1.19],
]

/** Outward offset and height, in metres, for the track-facing concrete wall profile. */
export const CONCRETE_WALL_PROFILE: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [0.04, 0.16],
  [0.1, 0.24],
  [0.16, 0.34],
  [0.22, 0.78],
  [0.24, 1.06],
  [0.24, 1.14],
  [0.44, 1.16],
]
