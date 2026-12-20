export const DEFAULT_QUALITY = 'medium'
export const QUALITY = {
  low: {
    labelKey: 'qualityLow',
    sceneryScale: 0.65,
    ratio: 0.85,
    pixels: 960 * 540,
    shadows: [1024, 1024, 512, 512],
  },
  medium: {
    labelKey: 'qualityMedium',
    sceneryScale: 1,
    ratio: 1,
    pixels: 1440 * 810,
    shadows: [2048, 1024, 1024, 512],
  },
  high: {
    labelKey: 'qualityHigh',
    sceneryScale: 1.5,
    ratio: 1.5,
    pixels: 1920 * 1080,
    shadows: [2048, 2048, 2048, 1024],
  },
  ultra: {
    labelKey: 'qualityUltra',
    sceneryScale: 2,
    ratio: 2,
    pixels: Infinity,
    shadows: [4096, 4096, 4096, 2048],
  },
}
export type QualityTier = keyof typeof QUALITY
