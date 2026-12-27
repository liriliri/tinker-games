import { clamp, lerp } from 'tinker-share/lib/math'
import { makeRng, hashSeed } from 'tinker-share/lib/textures/noise'
import type { PacejkaConfig, VehicleConfig } from './vehicleTypes'

export interface MfCalibration {
  B: number
  C: number
  E: number
  peakX: number
  inv: number
}

function rawMF(x: number, B: number, C: number, E: number): number {
  const Bx = B * x
  return Math.sin(C * Math.atan(Bx - E * (Bx - Math.atan(Bx))))
}

export function calibrateMF({ B, C, E }: PacejkaConfig): MfCalibration {
  let peakX = 0.1,
    peakY = 0
  for (let i = 1; i <= 400; i++) {
    const x = i * 0.005
    const y = rawMF(x, B, C, E)
    if (y > peakY) {
      peakY = y
      peakX = x
    }
  }
  return { B, C, E, peakX, inv: 1 / peakY }
}

export function mf(rho: number, k: MfCalibration): number {
  return rawMF(rho * k.peakX, k.B, k.C, k.E) * k.inv
}

// Deterministic road profile for straight-line shimmer; allocation-free at 240 Hz.
const BUMP_NODES = 512 // along the lap, ~ every 9 m on a 4.5 km circuit
export const BUMP_BANDS = 8 // across the track
const BUMP_TABLE: Float32Array = (() => {
  const rng = makeRng(hashSeed('physics/road-profile'))
  const t = new Float32Array(BUMP_NODES * BUMP_BANDS)
  for (let i = 0; i < t.length; i++) t[i] = rng() * 2 - 1
  return t
})()

const wrapIndex = (i: number, n: number): number => ((i % n) + n) % n

export function gearRpm(wheelOmega: number, ratio: number): number {
  return (Math.abs(wheelOmega * ratio) * 60) / (2 * Math.PI)
}

export function bumpAt(sNorm: number, band: number): number {
  const x = sNorm * BUMP_NODES
  const i0 = wrapIndex(Math.floor(x), BUMP_NODES)
  const i1 = (i0 + 1) % BUMP_NODES
  const f = x - Math.floor(x)
  const b0 = wrapIndex(Math.floor(band), BUMP_BANDS)
  const b1 = (b0 + 1) % BUMP_BANDS
  const g = band - Math.floor(band)
  const a = lerp(
    BUMP_TABLE[i0 * BUMP_BANDS + b0],
    BUMP_TABLE[i1 * BUMP_BANDS + b0],
    f,
  )
  const b = lerp(
    BUMP_TABLE[i0 * BUMP_BANDS + b1],
    BUMP_TABLE[i1 * BUMP_BANDS + b1],
    f,
  )
  return lerp(a, b, g)
}

// Kerb cross-section, matching the ribbon profile built by track/circuit.js.
const KERB_PROFILE: readonly (readonly [number, number])[] = [
  [0.0, 0.005],
  [0.35, 0.075],
  [0.86, 0.105],
  [1.15, 0.055],
  [1.5, -0.05],
]

export function kerbHeight(t: number): number {
  if (t <= 0) return 0
  for (let i = 1; i < KERB_PROFILE.length; i++) {
    const [x1, y1] = KERB_PROFILE[i]
    if (t <= x1) {
      const [x0, y0] = KERB_PROFILE[i - 1]
      return lerp(y0, y1, (t - x0) / (x1 - x0))
    }
  }
  return -0.05
}

export function mechanicalTorque(rpm: number): number {
  const n = rpm / 1000
  if (n < 4) return 260 + n * 40
  if (n < 6) return 420 + (n - 4) * 70
  if (n < 8) return 560 + (n - 6) * 15
  if (n < 10.5) return 590 + (n - 8) * 6
  if (n < 13) return 605 - (n - 10.5) * 16
  return 565 - (n - 13) * 45
}

export function fuelFlowKgPerHour(rpm: number): number {
  return rpm > 10500 ? 100 : 0.009 * rpm + 5.5
}

export function brakeFriction(temp: number, cfg: VehicleConfig): number {
  if (temp < cfg.brakeColdTemp) {
    return lerp(
      cfg.brakeColdFactor,
      1,
      clamp(temp / cfg.brakeColdTemp, 0, 1) ** 2,
    )
  }
  if (temp < cfg.brakeOptTemp) return 1
  return lerp(
    1,
    0.62,
    clamp(
      (temp - cfg.brakeOptTemp) / (cfg.brakeFadeTemp - cfg.brakeOptTemp),
      0,
      1,
    ),
  )
}
