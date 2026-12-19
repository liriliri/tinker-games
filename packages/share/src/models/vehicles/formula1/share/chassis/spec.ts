export const AXLE_FRONT_Z = -1.62
export const AXLE_REAR_Z = 1.98
export const TRACK_FRONT = 1.62 // distance between front hub centres
export const TRACK_REAR = 1.56

// Measured to the inner face of the endplate.
export const FW_HALF_SPAN = 0.9
export const FW_MAX_X = 0.926

export const RW_HALF_SPAN = 0.52
// Keep the main plane, DRS hinge and endplates aligned when changing the wing height.
export const RW_MAIN_Y = 0.812

export const RW_CHORD = 0.368

export interface DetailSpec {
  ring: number
  wingN: number
  wingSteps: number
  arc: number
  radial: number
  extras: boolean
  fences: number
  strakes: number
}

export const DETAIL: Record<string, DetailSpec> = {
  high: {
    ring: 48,
    wingN: 13,
    wingSteps: 23,
    arc: 88,
    radial: 12,
    extras: true,
    fences: 4,
    strakes: 3,
  },
  low: {
    ring: 14,
    wingN: 4,
    wingSteps: 7,
    arc: 26,
    radial: 6,
    extras: false,
    fences: 2,
    strakes: 0,
  },
}
export const detailOf = (name: string): DetailSpec => DETAIL[name] ?? DETAIL.low
