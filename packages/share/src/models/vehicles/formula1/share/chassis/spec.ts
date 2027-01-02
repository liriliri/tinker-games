import type { DetailLevel } from '../types'

export const AXLE_FRONT_Z = -1.62
export const AXLE_REAR_Z = 1.98
export const TRACK_FRONT = 1.62 // distance between front hub centres
export const TRACK_REAR = 1.56

// Measured to the inner face of the endplate.
export const FW_HALF_SPAN = 0.9

export const RW_HALF_SPAN = 0.52
// Keep the main plane, DRS hinge and endplates aligned when changing the wing height.
export const RW_MAIN_Y = 0.812

// Leave a slot ahead of the DRS hinge even when the flap is fully open.
export const RW_CHORD = 0.29

export interface DetailSpec {
  low?: boolean
  ring: number
  wingN: number
  wingSteps: number
  arc: number
  extras: boolean
  fences: number
  strakes: number
}

export const DETAIL: Record<DetailLevel, DetailSpec> = {
  high: {
    ring: 28,
    wingN: 7,
    wingSteps: 11,
    arc: 40,
    extras: true,
    fences: 4,
    strakes: 2,
  },
  medium: {
    ring: 24,
    wingN: 6,
    wingSteps: 11,
    arc: 36,
    extras: false,
    fences: 2,
    strakes: 0,
  },
  low: {
    low: true,
    ring: 8,
    wingN: 2,
    wingSteps: 2,
    arc: 12,
    extras: false,
    fences: 1,
    strakes: 0,
  },
}
