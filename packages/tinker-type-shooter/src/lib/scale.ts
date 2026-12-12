import clamp from 'licia/clamp'

/** Every gameplay length is authored for a 720px tall viewport. */
const DESIGN_HEIGHT = 720
const MIN_UNIT = 0.4
const MAX_UNIT = 4
/** Spawns stay inside this aspect ratio so ultra-wide windows keep the action tight. */
const MAX_FIELD_ASPECT = 16 / 9
/** Mean spawn-to-player distance of a 480×720 field, where enemy speeds were tuned. */
const REFERENCE_DISTANCE = 665

export interface View {
  width: number
  height: number
  /** Device pixels per design pixel. */
  unit: number
  fieldLeft: number
  fieldRight: number
  /** Speed multiplier that keeps the mean time-to-impact steady across aspect ratios. */
  fieldFactor: number
}

export const view: View = {
  width: 1280,
  height: 720,
  unit: 1,
  fieldLeft: 0,
  fieldRight: 1280,
  fieldFactor: 1,
}

export function updateView(width: number, height: number): View {
  const unit = clamp(height / DESIGN_HEIGHT, MIN_UNIT, MAX_UNIT)
  const fieldWidth = Math.min(width, DESIGN_HEIGHT * MAX_FIELD_ASPECT * unit)
  view.width = width
  view.height = height
  view.unit = unit
  view.fieldLeft = (width - fieldWidth) / 2
  view.fieldRight = view.fieldLeft + fieldWidth
  view.fieldFactor = clamp(
    Math.hypot(fieldWidth / unit / 4, DESIGN_HEIGHT * 0.92) /
      REFERENCE_DISTANCE,
    1,
    1.6,
  )
  return view
}

/** Converts a design-space length to device pixels. */
export function px(length: number): number {
  return length * view.unit
}
