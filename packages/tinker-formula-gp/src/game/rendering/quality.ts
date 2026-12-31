export const DEFAULT_QUALITY = 'medium'
export const QUALITY = {
  low: {
    labelKey: 'qualityLow',
    sceneryScale: 0.65,
    ratio: 0.75,
    pixels: 854 * 480,
    shadows: [1024, 1024, 512, 512],
  },
  medium: {
    labelKey: 'qualityMedium',
    sceneryScale: 1,
    ratio: 1,
    pixels: 1280 * 720,
    shadows: [2048, 1024, 1024, 512],
  },
  high: {
    labelKey: 'qualityHigh',
    sceneryScale: 1.5,
    ratio: 1.25,
    pixels: 1920 * 1080,
    shadows: [2048, 2048, 2048, 1024],
  },
  ultra: {
    labelKey: 'qualityUltra',
    sceneryScale: 0.65,
    ratio: 1.75,
    pixels: 3200 * 1800,
    shadows: [4096, 2048, 512, 256],
  },
}
export type QualityTier = keyof typeof QUALITY

export const AA_MODES = ['auto', 'fxaa', 'smaa', 'taa', 'off'] as const
export type AntiAliasing = (typeof AA_MODES)[number]
