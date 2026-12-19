/**
 * FORMULA GP — tyres, rims, brakes and the double-wishbone suspension linkage.
 *
 * Each corner is a small kinematic chain, all expressed in CAR-LOCAL space:
 *
 *   travelPivot (Group)   vertical travel, y = TYRE_RADIUS - squash + travel
 *     steerPivot (Group)  rotation.y = steer angle (front axle only)
 *       spinGroup (Group) rotation.x = wheel angle
 *         tyre, compound band, marbles, rim barrel, aero cover, nut, disc
 *       upright, caliper, brake drum + vanes   (steer, do not spin)
 *
 * The wishbones, track rod and pushrod are unit-length aerofoil sections
 * re-oriented every frame between a chassis-side pickup and an upright-side
 * pickup, so the linkage genuinely follows the wheel.
 *
 * TYRE SPEC (2022-onward 18" Pirelli proportions)
 *   front 305/720-R18 -> section 0.305 m, outer diameter 0.720 m
 *   rear  405/720-R18 -> section 0.405 m, outer diameter 0.720 m
 * The tyre is lathed from a shared cross-section profile; `v` runs 0 at the
 * inner bead, 0.5 at the crown, 1 at the OUTER bead (the mesh is mirrored per
 * side, so v = 1 always faces outboard and the moulded lettering reads the
 * right way round on both sides of the car). Under load the tyre is flattened
 * against the road and the sidewall bulges, both in the vertex shader,
 * un-rotated by the current wheel angle so the flat spot stays at the bottom
 * while the tyre spins.
 *
 * PUBLIC API
 *   buildWheelSet(materials, opts) -> WheelSet
 *   WheelSet.setSteer(rad)                  front wheels, +ve = turn right
 *   WheelSet.setSpin([fl,fr,rl,rr])         absolute wheel angle, radians
 *   WheelSet.setSuspension([fl,fr,rl,rr])   travel in metres, +ve = compressed
 *   WheelSet.setCompound('soft'|'medium'|'hard'|'inter'|'wet')
 *   WheelSet.setBrakeGlow(t | [fl,fr,rl,rr])   0..1 of peak disc temperature
 *   WheelSet.setTyreTemp([degC x4])         drives the hot-rubber sheen
 *   WheelSet.setRubberPickup(0..1)          marbles / pickup on the shoulders
 *   WheelSet.setWheelBlur(0..1)             manual override; otherwise automatic
 *   WheelSet.wheels[i]                      { travelPivot, steerPivot, spinGroup, ... }
 *
 * Wheel order is ALWAYS [frontLeft, frontRight, rearLeft, rearRight].
 */

export { buildWheelSet } from './wheelSet'
export { type WheelSet } from './wheelSet'
export { type TyreCompound } from './wheelTyre'
