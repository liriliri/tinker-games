/**
 * FORMULA GP — synthesised WebAudio engine with no samples or network fetches.
 * Browsers block audio until a user gesture, so nothing is constructed until
 * `resume()` runs and every method is safe to call earlier.
 */

import isFn from 'licia/isFn'
import { clamp } from 'tinker-share/lib/math'
import { rngFor, type Rng } from 'tinker-share/lib/textures/noise'
import {
  MIX_MODES,
  MODE_TO_MIX,
  SPACES,
  type AudioContextCtor,
  type EngineAudioContext,
  type EngineAudioOptions,
  type OpponentSlot,
  type VehicleLike,
  type WaveSet,
  type WindowWithWebkitAudio,
  type WorldLike,
} from './types'
import { makeImpulseResponse } from './dsp'
import { worldBox } from 'tinker-share/lib/audio/occlusion'
import type { Aabb } from 'tinker-share/lib/audio/occlusion'
import type { OscillatorPair } from 'tinker-share/lib/audio/dsp'
import { CarVoice } from './carVoice'
import { build, noiseBand } from './graph'
import { burst, playContact, playStartSignal, thump } from './effects'
import { updateEngine, updateDriveline } from './powertrain'
import { updateTyres, updateSurfaces, updateAero } from './drivingSounds'
import { updateListener, updateOpponents, updateSpace } from './spatial'

export class EngineAudio {
  private lastImpact = -Infinity
  ctx: EngineAudioContext | null
  _externalCtx: boolean
  _offline: boolean
  ready: boolean
  enabled: boolean
  masterVolume: number
  voiceCount: number

  vehicle: VehicleLike | null
  world: WorldLike | null

  clockOverride: number | null

  mix: string
  space: string

  _rng: Rng
  _boost: number
  _popTimer: number
  _grainTimer: number
  _onKerb: boolean
  _t: number
  _ersBlend: number
  _lastDrs: boolean
  _lx: number
  _ly: number
  _lz: number
  _lvx: number
  _lvy: number
  _lvz: number
  _hasListener: boolean
  _occBoxes: Aabb[]
  _order: OpponentSlot[]

  _built?: boolean

  declare noiseBuffer: AudioBuffer
  declare waves: WaveSet
  voices?: CarVoice[]

  declare master: GainNode
  declare softClip: WaveShaperNode
  declare comp: DynamicsCompressorNode
  declare airLP: BiquadFilterNode
  declare mixBus: GainNode
  declare reverbSend: GainNode
  declare busEngine: GainNode
  declare busIntake: GainNode
  declare busTurbo: GainNode
  declare busGearbox: GainNode
  declare busTyre: GainNode
  declare busSurface: GainNode
  declare busWind: GainNode
  declare busOpponents: GainNode
  declare busTransient: GainNode

  declare oscLow: OscillatorPair
  declare oscMid: OscillatorPair
  declare oscHigh: OscillatorPair
  declare jitterSrc: AudioBufferSourceNode
  declare jitterLP: BiquadFilterNode
  declare jitter: GainNode
  declare halfOrder: OscillatorNode
  declare halfGain: GainNode
  declare limiterOsc: OscillatorNode
  declare limiterDepth: GainNode
  declare gate: GainNode
  declare drive: GainNode
  declare shaper: WaveShaperNode
  declare dcBlock: BiquadFilterNode
  declare resBody: BiquadFilterNode
  declare resAirbox: BiquadFilterNode
  declare tone: BiquadFilterNode
  declare engineGain: GainNode
  declare exhaustBP: BiquadFilterNode
  declare exhaustGain: GainNode
  declare pipe: DelayNode
  declare pipeFB: GainNode
  declare pipeDamp: BiquadFilterNode
  declare pipeMix: GainNode
  declare clatter: AudioBufferSourceNode
  declare clatterBP: BiquadFilterNode
  declare clatterAM: GainNode
  declare camOsc: OscillatorNode
  declare camDepth: GainNode
  declare clatterGain: GainNode
  declare intakeBP: BiquadFilterNode
  declare intakeGain: GainNode
  declare idleSrc: AudioBufferSourceNode
  declare idleLP: BiquadFilterNode
  declare idleGain: GainNode
  declare idleSub: OscillatorNode
  declare idleSubLP: BiquadFilterNode
  declare idleSubGain: GainNode

  declare turbo1: OscillatorNode
  declare turbo2: OscillatorNode
  declare turboGain: GainNode
  declare turbo2Gain: GainNode
  declare mguh: OscillatorNode
  declare mguhGain: GainNode
  declare mguk: OscillatorNode
  declare mgukBP: BiquadFilterNode
  declare mgukGain: GainNode
  declare rushBP: BiquadFilterNode
  declare rushGain: GainNode

  declare gearFinal: OscillatorPair
  declare gearCluster: OscillatorPair

  declare scrubBP: BiquadFilterNode
  declare scrubGain: GainNode
  declare squeal: AudioBufferSourceNode
  declare squealBP: BiquadFilterNode
  declare squealGain: GainNode
  declare squealAM: GainNode
  declare stickSlip: OscillatorNode
  declare stickSlipDepth: GainNode
  declare lockBP: BiquadFilterNode
  declare lockGain: GainNode
  declare brakeBP: BiquadFilterNode
  declare brakeGain: GainNode

  declare ribOsc: OscillatorNode
  declare ribDepth: GainNode
  declare kerbNoise: AudioBufferSourceNode
  declare kerbLP: BiquadFilterNode
  declare kerbAM: GainNode
  declare kerbGain: GainNode
  declare roughBP: BiquadFilterNode
  declare roughGain: GainNode

  declare windLowBP: BiquadFilterNode
  declare windLowGain: GainNode
  declare windHiBP: BiquadFilterNode
  declare windHiGain: GainNode

  declare convA: ConvolverNode
  declare convB: ConvolverNode
  declare wetA: GainNode
  declare wetB: GainNode
  declare reverbReturn: GainNode

  declare _irCache: Record<string, AudioBuffer | null>
  declare _convSlot: 'A' | 'B'
  declare _spaceOf: { A: string; B: string }

  _lastGate?: number
  _spaceCheck?: number
  _load?: number

  constructor(o: EngineAudioOptions = {}) {
    this.ctx = o.context ?? null
    this._externalCtx = !!o.context
    this._offline = !!(
      o.context && isFn((o.context as OfflineAudioContext).startRendering)
    )
    this.ready = false
    this.enabled = o.enabled ?? true
    this.masterVolume = o.volume ?? 0.75
    this.voiceCount = o.voices ?? 10

    this.vehicle = null
    this.world = null

    this.clockOverride = null

    this.mix = 'chase'
    this.space = 'open'

    this._rng = rngFor('audio/runtime')
    this._boost = 0
    this._popTimer = 0
    this._grainTimer = 0
    this._onKerb = false
    this._t = 0
    this._ersBlend = 0
    this._lastDrs = false
    this._lx = 0
    this._ly = 0
    this._lz = 0
    this._lvx = 0
    this._lvy = 0
    this._lvz = 0
    this._hasListener = false
    this._occBoxes = []
    this._order = []
  }

  // -- lifecycle -----------------------------------------------------------

  /** Must be called from a user gesture (no-op and harmless before then). */
  async resume(): Promise<boolean> {
    if (!this.enabled) return false
    try {
      if (!this.ctx) {
        const AC: AudioContextCtor | undefined =
          window.AudioContext ||
          (window as WindowWithWebkitAudio).webkitAudioContext
        if (!AC) return false
        this.ctx = new AC({ latencyHint: 'interactive' })
      }
      if (!this._built) build(this)
      if (this._offline) {
        this.ready = true
        return true
      }
      const ctx = this.ctx as AudioContext
      if (ctx.state === 'suspended') await ctx.resume()
      this.ready = ctx.state === 'running'
      return this.ready
    } catch {
      this.enabled = false
      return false
    }
  }

  suspend(): void {
    if (!this.ctx || this._offline) return
    const ctx = this.ctx as AudioContext
    if (ctx.state === 'running') void ctx.suspend()
    this.ready = false
  }

  // -- wiring --------------------------------------------------------------

  attachPlayer(vehicle: VehicleLike): this {
    this.vehicle = vehicle
    return this
  }

  attachWorld(world: WorldLike): this {
    this.world = world
    this._occBoxes = []
    const stands = world?.environment?.grandstands ?? []
    for (const s of stands) {
      const b = worldBox(s)
      if (b) this._occBoxes.push(b)
    }
    return this
  }

  setMasterVolume(v: number): this {
    this.masterVolume = clamp(v, 0, 1)
    if (this.master) this.master.gain.value = this.masterVolume
    return this
  }

  setMix(name: string, immediate = false): this {
    if (!MIX_MODES[name]) return this
    this.mix = name
    if (!this._built) return this
    const t = this._now()
    const tau = immediate ? 0.001 : 0.1
    const m = MIX_MODES[name]
    const set = (bus: GainNode | undefined, v: number) =>
      bus?.gain.setTargetAtTime(v, t, tau)
    set(this.busEngine, m.engine)
    set(this.busIntake, m.intake)
    set(this.busTurbo, m.turbo)
    set(this.busGearbox, m.gearbox)
    set(this.busTyre, m.tyre)
    set(this.busSurface, m.surface)
    set(this.busWind, m.wind)
    set(this.busOpponents, m.opponents)
    this.reverbReturn?.gain.setTargetAtTime(m.reverb, t, tau)
    this.airLP?.frequency.setTargetAtTime(m.tone, t, tau)
    return this
  }

  setSpace(name: string, amount = 1): this {
    if (!SPACES[name] || !this._built) return this
    const t = this._now()
    if (name !== this.space) {
      const target = this._convSlot === 'A' ? 'B' : 'A'
      const conv = target === 'A' ? this.convA : this.convB
      if (this._spaceOf[target] !== name) {
        if (!this._irCache[name]) {
          this._irCache[name] = makeImpulseResponse(this.ctx!, {
            ...SPACES[name],
            seed: `audio/ir/${name}`,
          })
        }
        conv.buffer = this._irCache[name]
        this._spaceOf[target] = name
      }
      this._convSlot = target
      this.space = name
    }
    const g = SPACES[name].gain * clamp(amount, 0, 1.5)
    this.wetA.gain.setTargetAtTime(this._convSlot === 'A' ? g : 0, t, 0.25)
    this.wetB.gain.setTargetAtTime(this._convSlot === 'B' ? g : 0, t, 0.25)
    return this
  }

  _noiseBand(offset: number, bus: AudioNode, frequency: number, q: number) {
    return noiseBand(this, offset, bus, frequency, q)
  }

  _now(): number {
    return this.clockOverride ?? this.ctx!.currentTime
  }

  playStartSignal(go: boolean): void {
    playStartSignal(this, go)
  }

  playImpact(speed: number): void {
    if (speed < 1.2 || !this.ready || this.ctx?.state !== 'running') return
    const t = this._now()
    if (t - this.lastImpact < 0.35) return
    this.lastImpact = t
    playContact(this, clamp(speed / 16, 0.1, 1))
  }

  playKerb(intensity = 1): void {
    const i = clamp(intensity, 0, 1)
    thump(this, { freq: 62, gain: 0.3 * i, decay: 0.11 })
    burst(this, { freq: 520, Q: 0.9, gain: 0.18 * i, decay: 0.07 })
  }

  playGravel(intensity = 1): void {
    burst(this, {
      freq: 1900,
      Q: 0.8,
      gain: 0.14 * clamp(intensity, 0, 1),
      decay: 0.09,
    })
  }

  // -- per-frame update ----------------------------------------------------

  update(dt: number): void {
    if (!this.ready || !this.vehicle || !this._built) return
    const t = this._now()
    this._t += dt

    updateListener(this, dt, t)
    this._updateMixMode()
    updateEngine(this, dt, t)
    updateDriveline(this, t)
    updateTyres(this, t)
    updateSurfaces(this, dt, t)
    updateAero(this, t)
    updateOpponents(this, dt, t)
    updateSpace(this)
  }

  _updateMixMode(): void {
    const mode = this.world?.rig?.mode
    if (!mode) return
    const want = MODE_TO_MIX[mode] ?? 'chase'
    if (want !== this.mix) this.setMix(want)
  }

  dispose(): void {
    try {
      this.voices?.forEach((v) => v.dispose())
    } catch {}
    if (!this._externalCtx) {
      try {
        const ctx = this.ctx as AudioContext | null
        ctx?.close()
      } catch {}
    }
    this.ctx = null
    this.ready = false
    this._built = false
  }
}
