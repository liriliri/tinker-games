/** Racing line and quasi-steady speed profile, precomputed once per circuit and shared by every AI driver. */

import type * as THREE from 'three'
import { clamp, lerp, smoothLoop } from 'tinker-share/lib/math'
import type { Vehicle } from './vehicle'
import type {
  VehicleCircuit,
  VehicleCircuitSample,
  TrackOffset,
} from './vehicle/types'

export const CAR_HALF_WIDTH = 1.0
const EDGE_MARGIN = 0.1 // F1 cars genuinely put a wheel on the paint

export interface AICircuitSample extends VehicleCircuitSample {
  readonly position: THREE.Vector3
  readonly right: THREE.Vector3
}

/** Minimal structural view of `track/circuit.ts`; extends `VehicleCircuit` so the same object can be passed to `new Vehicle({ circuit })` without a cast. */
export interface AICircuit extends VehicleCircuit {
  readonly step: number
  readonly samples: readonly AICircuitSample[]
  curvatureAt(s: number): number
  gridSlot(i: number): TrackOffset
}

export type RacingLine = Float32Array & {
  limit?: number
}

export type SpeedProfile = Float32Array & {
  line?: RacingLine
}

const _lineCache = new WeakMap<AICircuit, RacingLine>()

export function racingLineFor(circuit: AICircuit): RacingLine {
  let line = _lineCache.get(circuit)
  if (!line) {
    line = buildRacingLine(circuit)
    _lineCache.set(circuit, line)
  }
  return line
}

export function installRacingLine(
  circuit: AICircuit,
  offsets: Float32Array,
  limit: number,
): void {
  const line: RacingLine = offsets.slice()
  line.limit = limit
  _lineCache.set(circuit, line)
}

export function buildRacingLine(circuit: {
  step: number
  halfWidth: number
  samples: readonly {
    position: { x: number; z: number }
    right: { x: number; z: number }
    curvature: number
  }[]
}): RacingLine & { limit: number } {
  const n = circuit.samples.length
  const step = circuit.step
  const limit = Math.max(0.6, circuit.halfWidth - CAR_HALF_WIDTH + EDGE_MARGIN)
  const iterations = 900
  const relax = 0.45
  const blend = 0.32
  const lateShift = 13 // metres of apex delay on a corner onto a straight

  // Flatten the geometry we need into plain arrays — this loop runs ~1.3M times.
  const cx = new Float64Array(n),
    cz = new Float64Array(n)
  const rx = new Float64Array(n),
    rz = new Float64Array(n)
  const kap = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const sm = circuit.samples[i]
    cx[i] = sm.position.x
    cz[i] = sm.position.z
    rx[i] = sm.right.x
    rz[i] = sm.right.z
    kap[i] = sm.curvature
  }

  const off = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    off[i] = clamp(
      Math.sign(kap[i]) * limit * clamp(Math.abs(kap[i]) * 150, 0, 1),
      -limit,
      limit,
    )
  }

  for (let pass = 0; pass < iterations; pass++) {
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n,
        q = (i + 1) % n
      const ax = cx[p] + rx[p] * off[p],
        az = cz[p] + rz[p] * off[p]
      const bx = cx[i] + rx[i] * off[i],
        bz = cz[i] + rz[i] * off[i]
      const dx = cx[q] + rx[q] * off[q],
        dz = cz[q] + rz[q] * off[q]
      const d = ((ax + dx) * 0.5 - bx) * rx[i] + ((az + dz) * 0.5 - bz) * rz[i]
      off[i] = clamp(off[i] + relax * d, -limit, limit)
    }
  }

  const blurred = smoothLoop(off, Math.max(2, Math.round(9 / step)), 3)
  for (let i = 0; i < n; i++)
    off[i] = clamp(lerp(off[i], blurred[i], blend), -limit, limit)

  // --- late apex ---
  const straightThresh = 1 / 320
  const runAhead = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let d = 0
    for (let k = 1; k < n && d < 420; k++) {
      if (Math.abs(kap[(i + k) % n]) > straightThresh) break
      d += step
    }
    runAhead[i] = d
  }
  const cornerMask = new Float64Array(n)
  for (let i = 0; i < n; i++)
    cornerMask[i] = clamp(Math.abs(kap[i]) * 220, 0, 1)
  const shiftRaw = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let best = 0
    for (let k = 0; k < 40; k++) best = Math.max(best, runAhead[(i + k) % n])
    shiftRaw[i] = clamp(best / 340, 0, 1) * cornerMask[i]
  }
  const shift = smoothLoop(shiftRaw, Math.max(3, Math.round(26 / step)), 3)

  const out = new Float32Array(n) as RacingLine
  for (let i = 0; i < n; i++) {
    const src = i - shift[i] * (lateShift / step)
    const f = ((src % n) + n) % n
    const a = Math.floor(f) % n,
      t = f - Math.floor(f)
    out[i] = clamp(lerp(off[a], off[(a + 1) % n], t), -limit, limit)
  }
  return Object.assign(out, { limit })
}

const _profileCache = new WeakMap<AICircuit, SpeedProfile>()

export function speedProfileFor(
  circuit: AICircuit,
  vehicle: Vehicle,
  opts?: SpeedProfileOptions,
): SpeedProfile {
  let p = _profileCache.get(circuit)
  if (!p) {
    p = buildSpeedProfile(circuit, vehicle, opts)
    _profileCache.set(circuit, p)
  }
  return p
}

export interface SpeedProfileOptions {
  line?: RacingLine
}

function buildSpeedProfile(
  circuit: AICircuit,
  vehicle: Vehicle,
  o: SpeedProfileOptions = {},
): SpeedProfile {
  const line = o.line ?? racingLineFor(circuit)
  const cfg = vehicle.cfg
  const n = circuit.samples.length
  const grip = 0.965 // fraction of peak the profile plans for
  const rearTraction = 0.66
  const power =
    cfg.maxTorque *
    ((2 * Math.PI * cfg.redline * 0.8) / 60) *
    cfg.driveEfficiency

  // --- geometry of the LINE (not the centreline) ---
  const px = new Float64Array(n),
    py = new Float64Array(n),
    pz = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const sm = circuit.samples[i]
    px[i] = sm.position.x + sm.right.x * line[i]
    py[i] = sm.position.y
    pz[i] = sm.position.z + sm.right.z * line[i]
  }
  const ds = new Float64Array(n) // arc length of segment i -> i+1
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    ds[i] =
      Math.hypot(px[j] - px[i], pz[j] - pz[i], py[j] - py[i]) || circuit.step
  }
  const kappa = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n,
      c = (i + 1) % n
    const ab = Math.hypot(px[i] - px[a], pz[i] - pz[a])
    const bc = Math.hypot(px[c] - px[i], pz[c] - pz[i])
    const ca = Math.hypot(px[a] - px[c], pz[a] - pz[c])
    const area =
      Math.abs(
        (px[i] - px[a]) * (pz[c] - pz[a]) - (px[c] - px[a]) * (pz[i] - pz[a]),
      ) * 0.5
    kappa[i] =
      area < 1e-7 || ab * bc * ca < 1e-7 ? 0 : (4 * area) / (ab * bc * ca)
  }
  const kSmooth = smoothLoop(kappa, 3, 2)

  const dragAccel = (v: number, cd: number): number => dragDecel(cfg, cd, v)
  const totalGrip = (v: number): number => vehicle.corneringLimit(v) * grip

  const cd = cfg.cdA * (1 - cfg.drsDragDrop)
  const vCap = Math.cbrt((2 * (power + cfg.ersPowerW)) / (cfg.rho * cd))

  const speeds = new Float32Array(n) as SpeedProfile

  // --- 1. quasi-steady cornering limit ---
  for (let i = 0; i < n; i++) {
    const k = Math.max(kSmooth[i], 1e-6)
    let v = 45
    for (let it = 0; it < 20; it++)
      v = Math.min(vCap, Math.sqrt(totalGrip(v) / k))
    speeds[i] = v
  }

  // --- 2. backward pass: braking ---
  for (let pass = 0; pass < 3; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = (i + 1) % n
      const vNext = speeds[j]
      const vMid = (speeds[i] + vNext) * 0.5
      const g = totalGrip(vMid)
      const lat = kSmooth[i] * vMid * vMid
      const longAvail = Math.sqrt(Math.max(0, g * g - lat * lat))
      const a = longAvail + dragAccel(vMid, cfg.cdA)
      speeds[i] = Math.min(speeds[i], Math.sqrt(vNext * vNext + 2 * a * ds[i]))
    }
  }

  // --- 3. forward pass: traction and power ---
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n
      const vPrev = speeds[p]
      const vMid = (vPrev + speeds[i]) * 0.5
      const g = totalGrip(vMid)
      const lat = kSmooth[p] * vMid * vMid
      const longAvail = Math.sqrt(Math.max(0, g * g - lat * lat)) * rearTraction
      const aPower =
        (power + cfg.ersPowerW * 0.5) / (cfg.mass * Math.max(vMid, 9))
      const a = Math.min(longAvail, aPower) - dragAccel(vMid, cfg.cdA)
      if (a <= 0) continue
      speeds[i] = Math.min(speeds[i], Math.sqrt(vPrev * vPrev + 2 * a * ds[p]))
    }
  }

  speeds.line = line
  return speeds
}

/** Linearly interpolate a looped profile sampled every `step` metres. */
export function sampleProfile(
  arr: ArrayLike<number>,
  s: number,
  step: number,
): number {
  const n = arr.length
  const f = s / step
  const i = Math.floor(f) % n
  return lerp(arr[i], arr[(i + 1) % n], f - Math.floor(f))
}

export function dragDecel(
  cfg: { rho: number; mass: number },
  cd: number,
  v: number,
): number {
  return (0.5 * cfg.rho * cd * v * v) / cfg.mass
}
