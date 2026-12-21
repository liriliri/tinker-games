import { TRACK_WIDTH } from '../track/circuit/layout'
import {
  HOARD_PANELS,
  type BoardTexturesOptions,
} from '../track/environment/common'

export const boardOptions = {
  'env/boardStand': { panels: 5, aspect: 3.75, seed: 19, height: 192 },
  'env/boardStandFront': {
    panels: 7,
    aspect: 4.3,
    seed: 53,
    height: 160,
    mix: 0.14,
  },
  'env/boardPitwall': { panels: 8, aspect: 6.1 / 0.95, seed: 41, height: 176 },
  'env/boardGantry': {
    panels: 8,
    aspect: (TRACK_WIDTH + 17) / 8 / 2.1,
    seed: 88,
    height: 176,
  },
  'env/boardTrack': {
    panels: HOARD_PANELS,
    aspect: 4,
    seed: 7,
    height: 192,
    mix: 0.17,
  },
} satisfies Record<string, BoardTexturesOptions>
