/**
 * The chassis dimensions: axle positions, track widths and the detail budget.
 *
 * Every builder takes a DetailSpec, so the budget is read from here.
 */

export const AXLE_FRONT_Z = -1.62
export const AXLE_REAR_Z = 1.98
export const TRACK_FRONT = 1.62 // distance between front hub centres
export const TRACK_REAR = 1.56

// Front wing half-span, to the INBOARD face of the endplate. The front tyre's
// outer face is at `TRACK_FRONT / 2 + TYRE_HALF_WIDTH_FRONT` = 0.9625 m; 0.900 +
// the endplate half-thickness puts the widest point at 0.943 m.
export const FW_HALF_SPAN = 0.9
// Nothing on the front wing may be outboard of this (metres from centreline).
// Below ~22 m the wing — 1.5 m nearer the lens — projects WIDER than the tyres.
export const FW_MAX_X = 0.926

export const RW_HALF_SPAN = 0.52
// Rear-wing main-plane leading-edge height, and the DRS flap hinge derived from
// it. These two numbers are a PAIR: the flap's leading edge has to sit in the
// main plane's wake with a visible slot. Main plane zLE 2.100, chord 0.330, aoa
// 0.28 -> trailing edge (0.883, 2.417); flap hinge (0.888, 2.372) is ~20 mm above.
// `DRS_HINGE`, the endplate top edge, the actuator fairing and the swan necks are
// one assembly — moving the plane alone turns the wing into a biplane.
export const RW_MAIN_Y = 0.812

export const RW_CHORD = 0.368

// Geometry budget: `high` ~55 k tris (player's car), `low` ~16 k tris (AI).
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
    ring: 32,
    wingN: 9,
    wingSteps: 15,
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
