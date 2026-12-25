import { TRACK_WIDTH } from '../track/circuit/layout'
import type { BoardTexturesOptions } from '../track/environment/common'

export const trackBoardKeys = [
  'env/boardTrackA',
  'env/boardTrackB',
  'env/boardTrackC',
] as const
const trackBoard = { panels: 1, aspect: 4, height: 192, preserveArtwork: true }
const standBoard = { panels: 3, preserveArtwork: true, wordmarkOnly: true }

export const boardOptions = {
  'env/boardStand': {
    ...standBoard,
    aspect: 6.25,
    seed: 19,
    height: 192,
  },
  'env/boardStandFront': {
    ...standBoard,
    aspect: 10,
    seed: 53,
    height: 120,
  },
  'env/boardPitwall': { panels: 8, aspect: 6.1 / 0.95, seed: 41, height: 176 },
  'env/boardGantry': {
    panels: 8,
    aspect: (TRACK_WIDTH + 17) / 8 / 2.1,
    seed: 88,
    height: 176,
    preserveArtwork: true,
  },
  [trackBoardKeys[0]]: { ...trackBoard, sponsor: 0 },
  [trackBoardKeys[1]]: { ...trackBoard, sponsor: 1 },
  [trackBoardKeys[2]]: { ...trackBoard, sponsor: 2 },
} satisfies Record<string, BoardTexturesOptions>
