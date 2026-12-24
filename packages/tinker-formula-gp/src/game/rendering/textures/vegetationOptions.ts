import type { TreeMassOptions } from 'tinker-share/textures/terrain/treeMass'
import { grassBlade } from 'tinker-share/textures/terrain/grassBlade'

export const vegetationOptions = {
  'env/scrubTex': {
    dark: [33, 41, 30],
    lit: [80, 90, 64],
    solid: 0.88,
    relief: 0.42,
    chew: 90,
    blobs: 1200,
  },
  'env/hedgeTex': {
    dark: [40, 48, 30],
    lit: [88, 98, 56],
    solid: 0.94,
    relief: 0.3,
    chew: 55,
    blobs: 1400,
    form: 0.62,
    hue: 0.16,
  },
  'env/massTex-mid': {
    dark: [46, 56, 40],
    lit: [92, 103, 70],
    chew: 150,
    form: 0.86,
    hue: 0.26,
    crown: 1.7,
    blobs: 1150,
  },
  'env/massTex-far': {
    dark: [56, 66, 58],
    lit: [92, 101, 84],
    chew: 180,
    form: 0.64,
    hue: 0.2,
    crown: 1.35,
    blobs: 1500,
  },
} satisfies Record<string, TreeMassOptions>

export const bladeTexture = () =>
  grassBlade.create({ key: 'env/blade', dry: 0.34 })
