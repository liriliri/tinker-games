import { rngFor } from '../textures/noise'

export type EarlyTap = readonly [number, number]

export interface OscillatorPair {
  osc: OscillatorNode
  gain: GainNode
}

export interface OscillatorPairOptions {
  wave?: PeriodicWave
  type?: OscillatorType
  frequency?: number
  destination?: AudioNode
}

export interface ImpulseResponseOptions {
  seconds?: number
  decay?: number
  predelay?: number
  damping?: number
  early?: readonly EarlyTap[]
  seed?: string
}

const CLIP_CEILING = 0.9

export function makeOscillatorPair(
  ctx: BaseAudioContext,
  { wave, type = 'sine', frequency = 60, destination }: OscillatorPairOptions,
): OscillatorPair {
  const osc = ctx.createOscillator()
  if (wave) osc.setPeriodicWave(wave)
  else osc.type = type
  osc.frequency.value = frequency
  const gain = ctx.createGain()
  gain.gain.value = 0
  if (destination) osc.connect(gain).connect(destination)
  else osc.connect(gain)
  osc.start()
  return { osc, gain }
}

export function driveCurve(n = 2048, negSlope = 1.42): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    c[i] = x >= 0 ? 1 - Math.exp(-x) : -(1 - Math.exp(x * negSlope))
  }
  const dc = c[n >> 1]
  for (let i = 0; i < n; i++) c[i] -= dc
  return c
}

export function softClipCurve(n = 8192, k = 1.6): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n)
  const norm = Math.tanh(k) / CLIP_CEILING
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    c[i] = Math.tanh(k * x) / norm
  }
  return c
}

export function makeNoiseBuffer(
  ctx: BaseAudioContext,
  seed = 'audio/noise',
): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 2)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  const rng = rngFor(seed)
  for (let i = 0; i < len; i++) d[i] = rng() * 2 - 1
  return buf
}

export function makeImpulseResponse(
  ctx: BaseAudioContext,
  opts: ImpulseResponseOptions = {},
): AudioBuffer {
  const {
    seconds = 1.8,
    decay = 3.0,
    predelay = 0.01,
    damping = 2.0,
    early = [],
    seed = 'audio/ir',
  } = opts
  const rate = ctx.sampleRate
  const len = Math.max(64, Math.floor(seconds * rate))
  const buf = ctx.createBuffer(2, len, rate)
  const rng = rngFor(seed)

  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    const pre = Math.floor(predelay * rate) + ch * 11
    let lp = 0
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / rate
      const u = t / seconds
      const fc = 320 + 11000 * Math.exp(-damping * t)
      const a = 1 - Math.exp((-2 * Math.PI * fc) / rate)
      lp += a * (rng() * 2 - 1 - lp)
      d[i] = lp * Math.exp(-decay * t) * (1 - u) * (1 - u)
    }
    for (const [dl, g] of early) {
      const i = Math.floor((dl + ch * 0.0013) * rate) + pre
      if (i < len - 4) {
        for (let k = 0; k < 5; k++)
          d[i + k] += g * (1 - k / 5) * (rng() * 2 - 1)
      }
    }
  }

  // Normalise for broadband input so the caller's gain is the only level knob.
  let e = 0
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) e += d[i] * d[i]
  }
  const norm = 0.5 / Math.sqrt(Math.max(1e-12, e))
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) d[i] *= norm
  }
  return buf
}
