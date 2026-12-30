/** Slipstream and dirty-air interaction between cars, applied once per step across the whole field. */

import { clamp } from 'tinker-share/lib/math'
import type { Vehicle } from './index'
import type { VehicleCircuit } from './types'

export function applyWakes(
  cars: ReadonlyArray<{ vehicle: Vehicle }>,
  circuit: Pick<VehicleCircuit, 'wrapS'>,
): void {
  for (const { vehicle: v } of cars) {
    let gap = Infinity
    let align = 0
    for (const { vehicle: o } of cars) {
      if (o === v) continue
      const ds = circuit.wrapS(o.trackS - v.trackS)
      if (ds <= 0.5 || ds > 70) continue
      const dLat = Math.abs(o.trackLateral - v.trackLateral)
      if (dLat > 5.5) continue
      if (ds < gap) {
        gap = ds
        align = clamp(1 - dLat / 5.5, 0, 1)
      }
    }
    if (gap === Infinity) {
      v.wake.dirty = 0
      v.wake.tow = 0
      continue
    }
    const near = clamp(1 - (gap - 3) / 55, 0, 1)
    v.wake.dirty = Math.pow(near, 1.35) * align
    v.wake.tow = clamp(1 - (gap - 3) / 30, 0, 1) * align
  }
}
