export const DEFAULT_QUALITY = 'medium'
// Output pixel caps and scene-to-output ratios matching the reference tiers.
export const QUALITY = {
  low: {
    labelKey: 'qualityLow',
    sceneryScale: 0.65,
    outputPixels: 1600 * 740,
    internalScale: 0.6,
    carShadowSize: 1024,
  },
  medium: {
    labelKey: 'qualityMedium',
    sceneryScale: 1,
    outputPixels: 1600 * 740,
    internalScale: 0.7,
    carShadowSize: 1536,
  },
  high: {
    labelKey: 'qualityHigh',
    sceneryScale: 1.5,
    outputPixels: 1920 * 1080,
    internalScale: 0.75,
    carShadowSize: 2048,
  },
  ultra: {
    labelKey: 'qualityUltra',
    sceneryScale: 0.65,
    outputPixels: 2560 * 1440,
    internalScale: 1,
    carShadowSize: 2048,
  },
}
export type QualityTier = keyof typeof QUALITY
export type QualityMode = QualityTier | 'auto'

const AUTO_TIERS = ['low', 'medium', 'high'] as const

/** One observation per resolution window. Let the internal scaler react first. */
export class AutoQuality {
  private slowWindows = 0
  private fastWindows = 0
  private upgradeCooldown = 0

  reset(): void {
    this.slowWindows = 0
    this.fastWindows = 0
    this.upgradeCooldown = 0
  }

  update(
    tier: QualityTier,
    fps: number,
    renderScale: number,
    floor: number,
  ): QualityTier {
    const index = AUTO_TIERS.findIndex((candidate) => candidate === tier)
    this.upgradeCooldown = Math.max(0, this.upgradeCooldown - 1)
    const slow = fps < 45 || (fps < 57 && renderScale <= floor)
    this.slowWindows = slow ? this.slowWindows + 1 : 0
    if (this.slowWindows >= 2 && index > 0) {
      this.reset()
      this.upgradeCooldown = 5
      return AUTO_TIERS[index - 1]
    }

    const fast = fps >= 59.2 && renderScale === 1 && !this.upgradeCooldown
    this.fastWindows = fast ? this.fastWindows + 1 : 0
    if (this.fastWindows >= 4 && index >= 0 && index < AUTO_TIERS.length - 1) {
      this.reset()
      return AUTO_TIERS[index + 1]
    }

    return tier
  }
}

export const AA_MODES = ['auto', 'fxaa', 'smaa', 'taa', 'off'] as const
export type AntiAliasing = (typeof AA_MODES)[number]
