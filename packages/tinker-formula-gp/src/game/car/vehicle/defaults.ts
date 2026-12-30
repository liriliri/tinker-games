/** Baseline car specification: the tuning table every Vehicle starts from before a caller overrides it. */

import type { VehicleConfig } from './types'

export const DEFAULT_CONFIG: VehicleConfig = {
  // ---- mass and geometry ----
  mass: 852, // kg, car + driver + mid-stint fuel
  unsprungPerCorner: 20, // kg — wheel, tyre, upright, brake, half the links
  inertiaYaw: 1150, // kg m^2
  inertiaPitch: 900,
  inertiaRoll: 112,
  wheelbase: 3.6,
  frontAxle: 1.62, // model origin -> front axle (chassis.js geometry)
  rearAxle: 1.98, // model origin -> rear axle
  cgBehind: 0.36, // CG sits this far behind the model origin -> 45/55
  trackFront: 1.62,
  trackRear: 1.56,
  cgHeight: 0.285,
  rollCentreFront: 0.03,
  rollCentreRear: 0.065,
  antiDive: 0.22, // fraction of front load transfer taken by the links
  antiSquat: 0.32,
  wheelRadius: 0.36, // unloaded
  wheelInertia: 1.45, // kg m^2 incl. disc, upright and driveshaft share

  // ---- aerodynamics ----
  // F = 0.5 rho C v^2; clA ~ 4.9 and cdA ~ 1.28 give ~5 g at 300 km/h and ~335 km/h terminal speed on the available power.
  rho: 1.225,
  clA: 4.9,
  cdA: 1.28,
  aeroBalance: 0.445, // fraction of downforce carried by the front axle
  rideHeightFront: 0.028, // static, metres (plank to road)
  rideHeightRear: 0.078,
  groundEffectGain: 0.42, // extra clA as the floor is sealed to the road
  groundEffectScale: 0.055,
  floorStallHeight: 0.01, // below this the floor stalls and downforce collapses
  rakeBalanceGain: 1.3, // aero balance shift per metre of rake change
  drsDragDrop: 0.235,
  drsDownforceDrop: 0.205,
  drsBalanceShift: 0.045, // DRS unloads the rear wing -> balance moves forward
  yawDamping: 260, // Nm per (rad/s) per (m/s) — aero weathervaning
  dirtyAirDownforce: 0.42, // downforce lost directly behind another car
  dirtyAirBalance: 0.055, // front wing suffers most -> understeer
  slipstreamDrag: 0.3,

  // ---- suspension ----
  springFront: 260000, // N/m at the wheel
  springRear: 190000,
  bumpFront: 7000, // Ns/m at the wheel
  reboundFront: 12000,
  bumpRear: 6000,
  reboundRear: 10000,
  arbFront: 40000, // N/m of roll-only wheel rate
  arbRear: 24000,
  bumpStopGap: 0.022, // travel before the packer takes over
  bumpStopRate: 1.2e6,
  droopLimit: 0.045,
  tyreRateFront: 260000, // carcass vertical rate
  tyreRateRear: 240000,
  tyreDamping: 2200,

  // ---- tyres ----
  muFront: 1.64,
  muRear: 1.7, // wider rear slick
  muLongBonus: 1.06, // longitudinal grip exceeds lateral slightly
  loadRefFront: 3100, // N at which mu = muFront
  loadRefRear: 3600,
  loadExponent: 0.135, // mu ~ (Fz/Fzref)^-loadExponent
  peakSlipRatio: 0.105,
  peakSlipAngle: 0.108, // tan(alpha) at peak — about 6.2 deg
  pacejka: { B: 7.4, C: 1.58, E: 0.94 },
  relaxLong: 0.28, // relaxation lengths, metres
  relaxLat: 0.45,
  toeFront: -0.0016, // radians, negative = toe-out
  toeRear: 0.0022,
  ackermann: 0.16,
  camberGain: 0.55, // grip lost per radian of body roll on the outside
  tyreOptTemp: 100, // deg C, surface
  tyreTempWindow: 30,
  tyreColdGrip: 0.8,
  tyrePressureCold: 1.55, // bar
  tyrePressureOpt: 1.85,
  muBase: 1.0, // global grip scale

  // ---- powertrain ceiling ----
  maxTorque: 605,

  // ---- powertrain ----
  redline: 15000,
  idleRpm: 4200,
  shiftRpm: 14600,
  fuelLhv: 43.0e6, // J/kg
  thermalEfficiency: 0.47,
  engineFrictionBase: 14, // Nm
  engineFrictionRpm: 0.0021,
  engineBrake: 58, // Nm of overrun braking at redline
  gearRatios: [5.06, 4.34, 3.73, 3.21, 2.76, 2.38, 2.06, 1.8],
  finalDrive: 3.3,
  driveEfficiency: 0.955,
  shiftTime: 0.042, // seconds of torque cut
  turboLag: 0.34, // spool time constant, seconds
  turboAntiLag: 0.09, // with the MGU-H spinning the compressor

  // ---- ERS ----
  ersPowerW: 120000, // MGU-K, regulation limit
  ersCapacityJ: 4.0e6,
  ersDeployPerLapJ: 4.0e6,
  ersHarvestKPerLapJ: 2.0e6,
  ersHarvestPowerW: 120000,
  mguHHarvestW: 45000, // from exhaust energy, straight to the battery

  // ---- differential ----
  diffPreload: 90, // Nm
  diffPowerRamp: 0.52, // fraction of drive torque available as lock
  diffCoastRamp: 0.24,
  diffViscous: 22, // Nm per rad/s of cross-axle speed difference

  // ---- brakes ----
  brakeTorqueFront: 11000, // Nm across the axle at full pedal, hot
  brakeTorqueRear: 7000,
  brakeBias: 0.585,
  brakeOptTemp: 620, // carbon: cold below ~350, fade above ~1000
  brakeColdTemp: 340,
  brakeFadeTemp: 1020,
  brakeColdFactor: 0.55,

  // ---- steering ----
  maxSteerAngle: 0.32, // radians at the road wheel
  steerSpeedFalloff: 0.55,

  // ---- surfaces ----
  kerbWidth: 1.15,
  kerbGrip: 0.86,
  runoffGrip: 0.88,
  gravelGrip: 0.59,
  grassGrip: 0.62,
  roadRoughness: 1.0, // scales the baked bump profile

  // ---- what the AI is allowed to BELIEVE about this car ----
  // Calibration for `corneringLimit()` only, fitted to sustained cornering rather than peak aero and grip.
  aeroEffectiveProfile: 0.24, // fraction of `clA` the car really makes in a corner
  gripEffectiveProfile: 0.8, // fraction of the closed-form axle-average mu

  // ---- assists (default: medium) ----
  assists: { traction: 0.5, abs: 0.5, stability: 0.35 },
}
