/**
 * FORMULA GP — F1 car body geometry (current-generation regulations).
 *
 * CONVENTIONS: +X = the car's right, +Y = up, -Z = forward; origin on the ground
 * plane at the centreline. BODY-UV (shared with livery.ts / materials.ts): u =
 * nose->tail, v = around the ring — 0 right, 0.25 top, 0.50 left, 0.75 floor.
 * `loft()` needs (ring tangent) x (row direction) to point OUT of the surface, so
 * every ring must read CLOCKWISE looking along the row direction.
 */

export { createCarModel } from './chassisModel'
export { type CarModel } from './chassisModel'
