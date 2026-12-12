import random from 'licia/random'
import { getSoundVolume } from '../lib/storage'

export type SfxName =
  | 'shoot'
  | 'miss'
  | 'hit'
  | 'target'
  | 'cancel'
  | 'spawn'
  | 'explode'
  | 'explodeSmall'
  | 'explodeLarge'
  | 'explodePlayer'
  | 'emp'
  | 'multi2'
  | 'multi3'
  | 'menuMove'
  | 'menuOk'

interface ToneOptions {
  type: OscillatorType
  from: number
  to: number
  duration: number
  gain: number
  delay?: number
}

interface NoiseOptions {
  from: number
  to: number
  duration: number
  gain: number
  delay?: number
  filter?: BiquadFilterType
}

type Sound = (ctx: AudioContext, out: AudioNode) => void

let context: AudioContext | null = null
let master: GainNode | null = null
let noiseBuffer: AudioBuffer | null = null

function ensureContext(): AudioContext | null {
  if (!context) {
    if (!window.AudioContext) return null
    context = new AudioContext()
    master = context.createGain()
    master.gain.value = getSoundVolume()
    master.connect(context.destination)
    noiseBuffer = context.createBuffer(
      1,
      context.sampleRate,
      context.sampleRate,
    )
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  return context
}

/** Call from a user gesture: browsers keep audio suspended until then. */
export function unlockAudio(): void {
  const ctx = ensureContext()
  if (ctx && ctx.state === 'suspended') void ctx.resume()
}

export function setSoundVolume(volume: number): void {
  if (context && master) master.gain.setValueAtTime(volume, context.currentTime)
}

function tone(ctx: AudioContext, out: AudioNode, options: ToneOptions): void {
  const start = ctx.currentTime + (options.delay ?? 0)
  const osc = ctx.createOscillator()
  const amp = ctx.createGain()
  osc.type = options.type
  osc.frequency.setValueAtTime(options.from, start)
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(options.to, 1),
    start + options.duration,
  )
  amp.gain.setValueAtTime(options.gain, start)
  amp.gain.exponentialRampToValueAtTime(0.0001, start + options.duration)
  osc.connect(amp)
  amp.connect(out)
  osc.start(start)
  osc.stop(start + options.duration + 0.02)
}

function noise(ctx: AudioContext, out: AudioNode, options: NoiseOptions): void {
  if (!noiseBuffer) return
  const start = ctx.currentTime + (options.delay ?? 0)
  const source = ctx.createBufferSource()
  source.buffer = noiseBuffer
  source.loop = true
  const filter = ctx.createBiquadFilter()
  filter.type = options.filter ?? 'lowpass'
  filter.frequency.setValueAtTime(options.from, start)
  filter.frequency.exponentialRampToValueAtTime(
    Math.max(options.to, 1),
    start + options.duration,
  )
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(options.gain, start)
  amp.gain.exponentialRampToValueAtTime(0.0001, start + options.duration)
  source.connect(filter)
  filter.connect(amp)
  amp.connect(out)
  source.start(start, random(0, 0.5, true))
  source.stop(start + options.duration + 0.02)
}

function arpeggio(notes: readonly number[]): Sound {
  return (ctx, out) => {
    notes.forEach((note, i) => {
      tone(ctx, out, {
        type: 'triangle',
        from: note,
        to: note,
        duration: 0.12,
        gain: 0.16,
        delay: i * 0.07,
      })
    })
  }
}

const SOUNDS: Record<SfxName, Sound> = {
  shoot: (ctx, out) =>
    tone(ctx, out, {
      type: 'square',
      from: 1500,
      to: 420,
      duration: 0.08,
      gain: 0.07,
    }),
  hit: (ctx, out) => {
    noise(ctx, out, {
      from: 5000,
      to: 1200,
      duration: 0.06,
      gain: 0.18,
      filter: 'highpass',
    })
    tone(ctx, out, {
      type: 'triangle',
      from: 320,
      to: 160,
      duration: 0.07,
      gain: 0.12,
    })
  },
  miss: (ctx, out) =>
    tone(ctx, out, {
      type: 'square',
      from: 170,
      to: 120,
      duration: 0.09,
      gain: 0.1,
    }),
  target: (ctx, out) => {
    tone(ctx, out, {
      type: 'sine',
      from: 880,
      to: 880,
      duration: 0.05,
      gain: 0.12,
    })
    tone(ctx, out, {
      type: 'sine',
      from: 1320,
      to: 1320,
      duration: 0.07,
      gain: 0.12,
      delay: 0.05,
    })
  },
  cancel: (ctx, out) =>
    tone(ctx, out, {
      type: 'triangle',
      from: 420,
      to: 180,
      duration: 0.12,
      gain: 0.12,
    }),
  spawn: (ctx, out) =>
    tone(ctx, out, {
      type: 'sine',
      from: 110,
      to: 330,
      duration: 0.25,
      gain: 0.1,
    }),
  explodeSmall: (ctx, out) =>
    noise(ctx, out, { from: 2600, to: 300, duration: 0.22, gain: 0.3 }),
  explode: (ctx, out) =>
    noise(ctx, out, { from: 1800, to: 160, duration: 0.4, gain: 0.38 }),
  explodeLarge: (ctx, out) => {
    noise(ctx, out, { from: 1400, to: 80, duration: 0.8, gain: 0.5 })
    tone(ctx, out, {
      type: 'sine',
      from: 110,
      to: 38,
      duration: 0.6,
      gain: 0.4,
    })
  },
  explodePlayer: (ctx, out) => {
    noise(ctx, out, { from: 2200, to: 60, duration: 1.3, gain: 0.6 })
    tone(ctx, out, {
      type: 'sawtooth',
      from: 220,
      to: 30,
      duration: 1.1,
      gain: 0.3,
    })
  },
  emp: (ctx, out) => {
    tone(ctx, out, {
      type: 'sawtooth',
      from: 60,
      to: 1900,
      duration: 0.9,
      gain: 0.2,
    })
    noise(ctx, out, {
      from: 300,
      to: 6000,
      duration: 1,
      gain: 0.3,
      filter: 'bandpass',
    })
  },
  multi2: arpeggio([660, 880]),
  multi3: arpeggio([660, 880, 1320]),
  menuMove: (ctx, out) =>
    tone(ctx, out, {
      type: 'sine',
      from: 520,
      to: 520,
      duration: 0.04,
      gain: 0.1,
    }),
  menuOk: (ctx, out) =>
    tone(ctx, out, {
      type: 'sine',
      from: 660,
      to: 990,
      duration: 0.1,
      gain: 0.14,
    }),
}

export function play(name: SfxName): void {
  const ctx = ensureContext()
  if (!ctx || !master || ctx.state !== 'running' || !getSoundVolume()) return
  SOUNDS[name](ctx, master)
}
