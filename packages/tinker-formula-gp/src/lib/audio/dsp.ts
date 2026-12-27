import { rngFor } from 'tinker-share/lib/textures/noise'
import type { FiringWaveOptions } from './types'

export {
  driveCurve,
  makeImpulseResponse,
  makeNoiseBuffer,
  makeOscillatorPair,
  softClipCurve,
} from 'tinker-share/lib/audio/dsp'

/** Even-fire 90 deg V6 on a split-pin crank: six blasts, 120 deg apart. */
const V6_FIRING_ANGLES = [0, 120, 240, 360, 480, 600]
const FIRING_HARMONICS = 168
export const IDLE_REF_RPM = 4200

/**
 * Analytic spectrum of one-sided exponential exhaust blasts over a 720 deg
 * cycle; even firing cancels every harmonic that is not a multiple of six, so
 * firing order falls out of the maths.
 */
export function firingWave(
  ctx: BaseAudioContext,
  {
    angles = V6_FIRING_ANGLES,
    width = 0.01,
    harmonics = FIRING_HARMONICS,
    scatter = 1.1,
    spread = 0.07,
    seed = 'audio/firing',
  }: FiringWaveOptions = {},
): PeriodicWave {
  const rng = rngFor(seed)
  const N = harmonics + 1
  const real = new Float32Array(N)
  const imag = new Float32Array(N)
  const phi = angles.map((a) => (a + rng.gauss() * scatter) / 720)
  const amp = angles.map(() => 1 + rng.gauss() * spread)
  const inv = 2 / angles.length

  for (let n = 1; n < N; n++) {
    const wi = 2 * Math.PI * n * width
    const d2 = 1 + wi * wi
    const hr = 1 / d2
    const hi = -wi / d2
    let sr = 0
    let si = 0
    for (let k = 0; k < phi.length; k++) {
      const th = -2 * Math.PI * n * phi[k]
      sr += amp[k] * Math.cos(th)
      si += amp[k] * Math.sin(th)
    }
    real[n] = inv * (hr * sr - hi * si)
    imag[n] = -inv * (hr * si + hi * sr)
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false })
}

export function pulseWave(
  ctx: BaseAudioContext,
  d = 0.35,
  harmonics = 48,
  polarity = -1,
): PeriodicWave {
  const N = harmonics + 1
  const real = new Float32Array(N)
  const imag = new Float32Array(N)
  for (let n = 1; n < N; n++) {
    const p = 2 * Math.PI * n
    const ph = p * d
    real[n] = polarity * 2 * (Math.sin(ph) / p)
    imag[n] = -polarity * 2 * (-(1 - Math.cos(ph)) / p)
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false })
}

/**
 * Warm, seamless 1 s V6 idle loop centred at `IDLE_REF_RPM` (35 Hz 720-deg
 * cycle, 210 Hz firing rate). Every harmonic and turbulence bin is an exact
 * integer Hz so the loop boundary is phase-continuous at any sample rate.
 */
export function makeIdleLoopBuffer(
  ctx: BaseAudioContext,
  seed = 'audio/idle',
): AudioBuffer {
  const rate = ctx.sampleRate
  const len = Math.round(rate) // 1.0 s -> integer cycles for 35 Hz / 210 Hz
  const raw = new Float64Array(len)
  const rng = rngFor(seed)
  const fCycle = IDLE_REF_RPM / 120 // 35 Hz
  const fFire = fCycle * 6 // 210 Hz

  // Warm low-mid formant envelope with steep rolloff above ~750 Hz to avoid harsh buzz.
  const formants = [
    { f0: 135, q: 1.9, amp: 1.55 },
    { f0: 265, q: 2.2, amp: 1.5 },
    { f0: 510, q: 2.1, amp: 0.65 },
  ]
  const formantGain = (f: number): number => {
    let g = 0.05
    for (const { f0, q, amp } of formants) {
      const r = f / f0
      g += amp / q / Math.max(0.14, Math.hypot(1 - r * r, r / q))
    }
    const lp = 1 / (1 + Math.pow(f / 750, 3.5))
    const hp = (f / 30) ** 2 / (1 + (f / 30) ** 2)
    return g * lp * hp
  }

  // 1. Multi-order phase-locked V6 harmonics.
  const maxH = Math.floor(1600 / fCycle)
  for (let k = 1; k <= maxH; k++) {
    const f = k * fCycle
    let w: number
    if (k % 6 === 0) {
      const idx = k / 6
      w = (1.0 / Math.pow(idx, 1.05)) * (idx % 2 === 1 ? 1.12 : 0.9)
    } else if (k % 3 === 0) {
      w = 0.56 / Math.pow(k / 3, 0.95)
    } else if (k % 2 === 0) {
      w = 0.34 / Math.pow(k / 2, 1.05)
    } else {
      w = 0.16 / Math.pow(k, 0.9)
    }
    const amp = w * formantGain(f)
    if (amp < 1e-4) continue
    const omega = (2 * Math.PI * f) / rate
    const ph = rng() * Math.PI * 2
    for (let i = 0; i < len; i++) raw[i] += amp * Math.sin(omega * i + ph)
  }

  // 2. Soft periodic exhaust breath modulated by the firing pulse train.
  const breath = new Float64Array(len)
  for (let f = 120; f <= 1350; f += 19) {
    const freq = f + Math.floor(rng() * 7)
    const amp = formantGain(freq) * 0.045
    const omega = (2 * Math.PI * freq) / rate
    const ph = rng() * Math.PI * 2
    for (let i = 0; i < len; i++) breath[i] += amp * Math.sin(omega * i + ph)
  }
  const fireOmega = (2 * Math.PI * fFire) / rate
  for (let i = 0; i < len; i++) {
    const gate = 0.62 + 0.38 * Math.sin(fireOmega * i)
    raw[i] = Math.tanh((raw[i] + breath[i] * gate) * 1.15)
  }

  // Circularly align index 0 to the quietest zero-crossing.
  let best = 0
  let bestScore = Infinity
  for (let i = 0; i < len; i++) {
    const c = raw[i]
    const p = raw[(i + len - 1) % len]
    const n = raw[(i + 1) % len]
    const score = Math.abs(c) + Math.abs(c - p) * 2 + Math.abs(n - c) * 2
    if (score < bestScore) {
      bestScore = score
      best = i
    }
  }

  let peak = 1e-6
  for (let i = 0; i < len; i++) {
    const a = Math.abs(raw[i])
    if (a > peak) peak = a
  }
  const scale = 0.8 / peak

  const buf = ctx.createBuffer(1, len, rate)
  const out = buf.getChannelData(0)
  for (let i = 0; i < len; i++) out[i] = raw[(i + best) % len] * scale
  return buf
}
