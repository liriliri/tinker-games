import { type BurstOptions, type ThumpOptions } from './types'
import type { EngineAudio } from './index'

export function burst(
  audio: EngineAudio,
  {
    freq = 260,
    Q = 2,
    gain = 0.5,
    decay = 0.12,
    type = 'bandpass',
    at = 0,
    attack = 0.002,
    am = 0,
  }: BurstOptions = {},
): void {
  if (!audio._built) return
  const ctx = audio.ctx!
  const t = audio._now() + at
  const src = ctx.createBufferSource()
  src.buffer = audio.noiseBuffer
  src.loop = true
  src.playbackRate.value = 0.8 + audio._rng() * 0.5
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = Q
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay)
  src.connect(f).connect(g)

  if (am > 0) {
    const lfo = ctx.createOscillator()
    lfo.type = 'square'
    lfo.frequency.value = am
    const depth = ctx.createGain()
    depth.gain.value = 0.7
    const vca = ctx.createGain()
    vca.gain.value = 0.5
    lfo.connect(depth).connect(vca.gain)
    lfo.start(t)
    lfo.stop(t + decay + 0.02)
    g.connect(vca).connect(audio.busTransient)
  } else {
    g.connect(audio.busTransient)
  }

  src.start(t, audio._rng() * 1.8)
  src.stop(t + decay + 0.03)
}

export function thump(
  audio: EngineAudio,
  {
    freq = 90,
    gain = 0.35,
    decay = 0.1,
    at = 0,
    type = 'sine',
  }: ThumpOptions = {},
): void {
  if (!audio._built) return
  const ctx = audio.ctx!
  const t = audio._now() + at
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq * 1.9, t)
  o.frequency.exponentialRampToValueAtTime(freq, t + decay * 0.7)
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay)
  o.connect(g).connect(audio.busTransient)
  o.start(t)
  o.stop(t + decay + 0.02)
}

export function playContact(audio: EngineAudio, intensity: number): void {
  const ctx = audio.ctx!
  const t = audio._now()
  const thud = ctx.createOscillator()
  const envelope = ctx.createGain()
  thud.frequency.setValueAtTime(95, t)
  thud.frequency.exponentialRampToValueAtTime(45, t + 0.12)
  envelope.gain.setValueAtTime(0, t)
  envelope.gain.linearRampToValueAtTime(0.4 * intensity, t + 0.006)
  envelope.gain.setTargetAtTime(0, t + 0.01, 0.04)
  thud.connect(envelope).connect(audio.busTransient)
  thud.start(t)
  thud.stop(t + 0.3)
  thud.onended = () => {
    thud.disconnect()
    envelope.disconnect()
  }

  burst(audio, {
    freq: 1400 + audio._rng() * 900,
    Q: 1.3,
    attack: 0.008,
    gain: 0.45 * intensity,
    decay: 0.18 + 0.25 * intensity,
  })
}

export function playStartSignal(audio: EngineAudio, go: boolean): void {
  const ctx = audio.ctx
  if (!audio.enabled || !audio.ready || !ctx || ctx.state !== 'running') return

  const t = audio._now() + 0.005
  const playTone = (
    frequency: number,
    duration: number,
    gain: number,
    type: OscillatorType = 'sine',
  ) => {
    const tone = ctx.createOscillator()
    const envelope = ctx.createGain()
    tone.type = type
    tone.frequency.value = frequency
    envelope.gain.setValueAtTime(0, t)
    envelope.gain.linearRampToValueAtTime(gain, t + 0.006)
    envelope.gain.setTargetAtTime(0, t + duration * 0.55, duration * 0.22)
    tone.connect(envelope).connect(audio.busTransient)
    tone.start(t)
    tone.stop(t + duration + 0.25)
    tone.onended = () => {
      tone.disconnect()
      envelope.disconnect()
    }
  }

  if (go) {
    playTone(392, 0.34, 0.22, 'triangle')
    playTone(784, 0.3, 0.12)
    playTone(1176, 0.2, 0.035)
  } else {
    playTone(262, 0.15, 0.24, 'triangle')
    playTone(524, 0.11, 0.09)
    playTone(786, 0.085, 0.025)
  }
}
