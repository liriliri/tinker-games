/**
 * Every sound is synthesised in the browser with the Web Audio API, so the
 * package ships no audio files and the game stays completely offline.
 */

type SoundKey =
  | 'select'
  | 'move'
  | 'rotate'
  | 'hold'
  | 'lock'
  | 'clear'
  | 'tetris'
  | 'tspin'
  | 'attack'
  | 'garbage'
  | 'levelup'
  | 'gameover'

const MASTER_GAIN = 0.9
const WET_GAIN = 0.16
const REVERB_SECONDS = 0.22

type AudioContextConstructor = new () => AudioContext

interface WebkitAudioWindow extends Window {
  webkitAudioContext?: AudioContextConstructor
}

interface ToneOptions {
  start: number
  dur: number
  freq: number
  freqEnd?: number
  gain: number
  wave?: OscillatorType
  attack?: number
}

interface NoiseOptions {
  start: number
  dur: number
  gain: number
  filter?: BiquadFilterType
  freq?: number
  freqEnd?: number
  q?: number
}

class AudioManager {
  private context: AudioContext | null = null
  private bus: GainNode | null = null
  private master: GainNode | null = null
  private noiseBuffer: AudioBuffer | null = null
  private enabled = true

  /** Creates the audio graph; the context stays suspended until a gesture. */
  init(): void {
    if (this.context) return
    const scope = window as WebkitAudioWindow
    const Ctor: AudioContextConstructor | undefined =
      typeof AudioContext !== 'undefined'
        ? AudioContext
        : scope.webkitAudioContext
    if (!Ctor) return

    const ctx = new Ctor()
    this.context = ctx
    this.buildGraph(ctx)
    this.bindUnlock(ctx)
  }

  isEnabled(): boolean {
    return this.enabled
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
  }

  play(key: SoundKey, volume = 1): void {
    if (!this.enabled) return
    const ctx = this.context
    const bus = this.bus
    if (!ctx || !bus) return

    const out = ctx.createGain()
    out.gain.value = volume
    out.connect(bus)

    const t = ctx.currentTime
    switch (key) {
      case 'select':
        this.tone(out, {
          start: t,
          dur: 0.05,
          freq: 880,
          freqEnd: 820,
          gain: 0.16,
          wave: 'square',
        })
        this.tone(out, {
          start: t + 0.05,
          dur: 0.07,
          freq: 1320,
          freqEnd: 1240,
          gain: 0.14,
          wave: 'square',
        })
        break
      case 'move':
        this.tone(out, {
          start: t,
          dur: 0.035,
          freq: 520,
          freqEnd: 470,
          gain: 0.07,
          wave: 'square',
        })
        break
      case 'rotate':
        this.tone(out, {
          start: t,
          dur: 0.06,
          freq: 700,
          freqEnd: 840,
          gain: 0.11,
          wave: 'triangle',
        })
        break
      case 'hold':
        this.tone(out, {
          start: t,
          dur: 0.06,
          freq: 523,
          freqEnd: 500,
          gain: 0.12,
          wave: 'sine',
        })
        this.tone(out, {
          start: t + 0.06,
          dur: 0.11,
          freq: 784,
          freqEnd: 760,
          gain: 0.12,
          wave: 'sine',
        })
        break
      case 'lock':
        // The pitch drop is what makes a hit read as a hit.
        this.tone(out, {
          start: t,
          dur: 0.14,
          freq: 260,
          freqEnd: 80,
          gain: 0.2,
          wave: 'sine',
        })
        this.noise(out, {
          start: t,
          dur: 0.05,
          gain: 0.1,
          filter: 'lowpass',
          freq: 900,
        })
        break
      case 'clear':
        this.arp(out, t, [523, 659, 784], 0.07, 0.13, 'triangle')
        break
      case 'tetris':
        this.arp(out, t, [523, 659, 784, 1047], 0.085, 0.13, 'square')
        break
      case 'tspin':
        this.arp(out, t, [880, 1108, 1318, 1568], 0.07, 0.12, 'triangle')
        break
      case 'attack':
        this.noise(out, {
          start: t,
          dur: 0.2,
          gain: 0.16,
          filter: 'bandpass',
          freq: 2600,
          freqEnd: 380,
          q: 1.2,
        })
        this.tone(out, {
          start: t,
          dur: 0.22,
          freq: 420,
          freqEnd: 90,
          gain: 0.16,
          wave: 'square',
        })
        break
      case 'garbage':
        this.noise(out, {
          start: t,
          dur: 0.34,
          gain: 0.18,
          filter: 'lowpass',
          freq: 420,
          freqEnd: 120,
        })
        this.tone(out, {
          start: t,
          dur: 0.34,
          freq: 120,
          freqEnd: 55,
          gain: 0.16,
          wave: 'sawtooth',
        })
        break
      case 'levelup':
        this.arp(out, t, [659, 784, 988, 1319], 0.085, 0.12, 'square')
        break
      case 'gameover':
        this.tone(out, {
          start: t,
          dur: 0.7,
          freq: 440,
          freqEnd: 110,
          gain: 0.16,
          wave: 'triangle',
        })
        this.noise(out, {
          start: t + 0.1,
          dur: 0.5,
          gain: 0.06,
          filter: 'lowpass',
          freq: 300,
          freqEnd: 90,
        })
        break
    }
  }

  /** Plays the notes one after another, the way a chime or fanfare reads. */
  private arp(
    out: AudioNode,
    start: number,
    freqs: number[],
    step: number,
    gain: number,
    wave: OscillatorType,
  ): void {
    freqs.forEach((freq, index) => {
      this.tone(out, {
        start: start + index * step,
        dur: step * 1.6,
        freq,
        freqEnd: freq * 0.985,
        gain,
        wave,
      })
    })
  }

  private tone(out: AudioNode, options: ToneOptions): void {
    const ctx = this.context
    if (!ctx) return
    const osc = ctx.createOscillator()
    osc.type = options.wave ?? 'triangle'
    osc.frequency.setValueAtTime(options.freq, options.start)
    if (options.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, options.freqEnd),
        options.start + options.dur,
      )
    }

    const env = ctx.createGain()
    const attack = options.attack ?? 0.004
    env.gain.setValueAtTime(0.0001, options.start)
    env.gain.exponentialRampToValueAtTime(options.gain, options.start + attack)
    env.gain.exponentialRampToValueAtTime(0.0001, options.start + options.dur)

    osc.connect(env).connect(out)
    osc.start(options.start)
    osc.stop(options.start + options.dur + 0.02)
  }

  private noise(out: AudioNode, options: NoiseOptions): void {
    const ctx = this.context
    if (!ctx) return
    if (!this.noiseBuffer) {
      const length = Math.floor(ctx.sampleRate)
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1
      }
      this.noiseBuffer = buffer
    }

    const source = ctx.createBufferSource()
    source.buffer = this.noiseBuffer
    source.loop = true

    const filter = ctx.createBiquadFilter()
    filter.type = options.filter ?? 'lowpass'
    filter.frequency.setValueAtTime(options.freq ?? 1200, options.start)
    if (options.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, options.freqEnd),
        options.start + options.dur,
      )
    }
    filter.Q.value = options.q ?? 1

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, options.start)
    env.gain.exponentialRampToValueAtTime(options.gain, options.start + 0.004)
    env.gain.exponentialRampToValueAtTime(0.0001, options.start + options.dur)

    source.connect(filter).connect(env).connect(out)
    source.start(options.start, Math.random() * 0.5)
    source.stop(options.start + options.dur + 0.02)
  }

  private buildGraph(ctx: AudioContext): void {
    const bus = ctx.createGain()
    const master = ctx.createGain()
    master.gain.value = MASTER_GAIN

    const dry = ctx.createGain()
    dry.gain.value = 1
    const wet = ctx.createGain()
    wet.gain.value = WET_GAIN

    bus.connect(dry).connect(master)
    bus.connect(this.createReverb(ctx)).connect(wet).connect(master)
    master.connect(ctx.destination)

    this.bus = bus
    this.master = master
  }

  /** A short decaying noise burst gives the dry blips a sense of space. */
  private createReverb(ctx: AudioContext): ConvolverNode {
    const length = Math.floor(ctx.sampleRate * REVERB_SECONDS)
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel)
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3)
      }
    }
    const convolver = ctx.createConvolver()
    convolver.buffer = impulse
    return convolver
  }

  /** Browsers only let audio start after the user interacts with the page. */
  private bindUnlock(ctx: AudioContext): void {
    const unlock = () => {
      void ctx.resume()
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
  }
}

let manager: AudioManager | null = null

export function initAudio(): AudioManager {
  if (!manager) {
    manager = new AudioManager()
  }
  return manager
}

export function getAudio(): AudioManager | null {
  return manager
}

export function playSound(key: SoundKey, volume = 1): void {
  manager?.play(key, volume)
}
