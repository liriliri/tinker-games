export { UP, TRACK_WIDTH, VERGE, crossSlope } from 'tinker-share/scenes/track'

import { clamp } from 'tinker-share/lib/math'
import { VERGE } from 'tinker-share/scenes/track'

export const KERB_TILE = 4.0 // metres per kerbStripe tile (worldSize)

/**
 * Drop from the road edge across the paved shoulder; the road, kerb flange and
 * carved terrain share it, so the kerb cannot float above the asphalt.
 */
export function vergeDroop(halfWidth: number, lateralAbs: number): number {
  return (
    clamp(VERGE / 22, 0, 1) *
    0.85 *
    clamp((lateralAbs - halfWidth) / VERGE, 0, 1)
  )
}
