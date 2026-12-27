/**
 * FORMULA GP — synthesised WebAudio engine with no samples or network fetches.
 * Browsers block audio until a user gesture, so nothing is constructed until
 * `resume()` runs and every method is safe to call earlier.
 */

import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { rngFor, type Rng } from 'tinker-share/lib/textures/noise'
import {
  MIX_MODES,
  MODE_TO_MIX,
  SPACES,
  type Aabb,
  type AudioContextCtor,
  type BurstOptions,
  type EngineAudioContext,
  type EngineAudioOptions,
  type FieldCarLike,
  type OpponentSlot,
  type OscillatorPair,
  type ThumpOptions,
  type VehicleLike,
  type WaveSet,
  type WindowWithWebkitAudio,
  type WorldLike,
} from './audio/types'
import {
  IDLE_REF_RPM,
  driveCurve,
  firingWave,
  makeIdleLoopBuffer,
  makeImpulseResponse,
  makeNoiseBuffer,
  makeOscillatorPair,
  pulseWave,
  softClipCurve,
} from './audio/dsp'
import { segmentHitsBox, worldBox } from './audio/occlusion'
import { CarVoice } from './audio/carVoice'

const SPEED_OF_SOUND = 343

/** Binds ramps to the frame clock so every updater shares one timestamp. */
const rampTo =
  (t: number) =>
  (p: AudioParam, x: number, tau: number): void => {
    p.setTargetAtTime(x, t, tau)
  }

export class EngineAudio {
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
  _lastGear: number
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
      o.context &&
      typeof (o.context as OfflineAudioContext).startRendering === 'function'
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
    this._lastGear = 1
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
      if (!this._built) this._build()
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

  _build(): void {
    this._built = true
    const ctx = this.ctx!

    this.noiseBuffer = makeNoiseBuffer(ctx)
    this.waves = {
      low: firingWave(ctx, {
        width: 0.018,
        scatter: 1.9,
        spread: 0.1,
        seed: 'audio/firing/low',
      }),
      mid: firingWave(ctx, {
        width: 0.0085,
        scatter: 1.2,
        spread: 0.07,
        seed: 'audio/firing/mid',
      }),
      high: firingWave(ctx, {
        width: 0.0038,
        scatter: 0.7,
        spread: 0.05,
        seed: 'audio/firing/high',
      }),
      cut: pulseWave(ctx, 0.3, 40, -1),
      rib: pulseWave(ctx, 0.42, 26, 1),
    }

    this._buildMaster()
    this._buildEngine()
    this._buildTurbo()
    this._buildGearbox()
    this._buildTyres()
    this._buildSurfaces()
    this._buildAero()
    this._buildSpace()

    const voices: CarVoice[] = []
    for (let i = 0; i < this.voiceCount; i++) voices.push(new CarVoice(this, i))
    this.voices = voices

    this.setMix(this.mix, true)
  }

  _noiseSource(offset = 0): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource()
    src.buffer = this.noiseBuffer
    src.loop = true
    src.start(0, (offset % 1) * 1.9)
    return src
  }

  _noiseBand(
    offset: number,
    bus: AudioNode,
    frequency: number,
    q: number,
  ): {
    source: AudioBufferSourceNode
    filter: BiquadFilterNode
    gain: GainNode
  } {
    const ctx = this.ctx!
    const source = this._noiseSource(offset)
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = frequency
    filter.Q.value = q
    const gain = ctx.createGain()
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(bus)
    return { source, filter, gain }
  }

  _buildMaster(): void {
    const ctx = this.ctx!

    this.master = ctx.createGain()
    this.master.gain.value = this.masterVolume
    this.master.connect(ctx.destination)

    this.softClip = ctx.createWaveShaper()
    this.softClip.curve = softClipCurve()
    this.softClip.oversample = '4x'
    this.softClip.connect(this.master)

    this.comp = ctx.createDynamicsCompressor()
    this.comp.threshold.value = -5
    this.comp.knee.value = 8
    this.comp.ratio.value = 5
    this.comp.attack.value = 0.004
    this.comp.release.value = 0.22
    this.comp.connect(this.softClip)

    this.airLP = ctx.createBiquadFilter()
    this.airLP.type = 'lowpass'
    this.airLP.frequency.value = 12000
    this.airLP.Q.value = 0.5
    this.airLP.connect(this.comp)

    this.mixBus = ctx.createGain()
    this.mixBus.gain.value = 1
    this.mixBus.connect(this.airLP)

    this.reverbSend = ctx.createGain()
    this.reverbSend.gain.value = 1

    const bus = (send: number): GainNode => {
      const n = ctx.createGain()
      n.gain.value = 1
      n.connect(this.mixBus)
      if (send > 0) {
        const s = ctx.createGain()
        s.gain.value = send
        n.connect(s).connect(this.reverbSend)
      }
      return n
    }
    this.busEngine = bus(0.9)
    this.busIntake = bus(0.5)
    this.busTurbo = bus(0.7)
    this.busGearbox = bus(0.4)
    this.busTyre = bus(0.6)
    this.busSurface = bus(0.5)
    this.busWind = bus(0)
    this.busOpponents = bus(0) // voices add their own distance-scaled send
    this.busTransient = bus(1.0)
  }

  // -- engine core ---------------------------------------------------------

  _buildEngine(): void {
    const ctx = this.ctx!

    this.oscLow = makeOscillatorPair(ctx, { wave: this.waves.low })
    this.oscMid = makeOscillatorPair(ctx, { wave: this.waves.mid })
    this.oscHigh = makeOscillatorPair(ctx, { wave: this.waves.high })

    this.jitterSrc = this._noiseSource(0.13)
    this.jitterLP = ctx.createBiquadFilter()
    this.jitterLP.type = 'lowpass'
    this.jitterLP.frequency.value = 22
    this.jitterLP.Q.value = 0.7
    this.jitter = ctx.createGain()
    this.jitter.gain.value = 0
    this.jitterSrc.connect(this.jitterLP).connect(this.jitter)
    this.jitter.connect(this.oscLow.osc.frequency)
    this.jitter.connect(this.oscMid.osc.frequency)
    this.jitter.connect(this.oscHigh.osc.frequency)

    const halfOrder = makeOscillatorPair(ctx, {
      type: 'triangle',
      frequency: 60,
    })
    this.halfOrder = halfOrder.osc
    this.halfGain = halfOrder.gain

    const limiter = makeOscillatorPair(ctx, {
      wave: this.waves.cut,
      frequency: 58,
    })
    this.limiterOsc = limiter.osc
    this.limiterDepth = limiter.gain

    this.gate = ctx.createGain()
    this.gate.gain.value = 1
    this.limiterDepth.connect(this.gate.gain)

    this.drive = ctx.createGain()
    this.drive.gain.value = 1

    this.shaper = ctx.createWaveShaper()
    this.shaper.curve = driveCurve()
    this.shaper.oversample = '2x'

    this.dcBlock = ctx.createBiquadFilter()
    this.dcBlock.type = 'highpass'
    this.dcBlock.frequency.value = 46
    this.dcBlock.Q.value = 0.7

    this.resBody = ctx.createBiquadFilter()
    this.resBody.type = 'peaking'
    this.resBody.frequency.value = 340
    this.resBody.Q.value = 1.5
    this.resBody.gain.value = 4

    this.resAirbox = ctx.createBiquadFilter()
    this.resAirbox.type = 'peaking'
    this.resAirbox.frequency.value = 1500
    this.resAirbox.Q.value = 2.2
    this.resAirbox.gain.value = 4

    this.tone = ctx.createBiquadFilter()
    this.tone.type = 'lowpass'
    this.tone.frequency.value = 6000
    this.tone.Q.value = 0.8

    this.engineGain = ctx.createGain()
    this.engineGain.gain.value = 0

    this.oscLow.gain.connect(this.gate)
    this.oscMid.gain.connect(this.gate)
    this.oscHigh.gain.connect(this.gate)
    this.halfGain.connect(this.gate)
    this.gate
      .connect(this.drive)
      .connect(this.shaper)
      .connect(this.dcBlock)
      .connect(this.resBody)
      .connect(this.resAirbox)
      .connect(this.tone)
      .connect(this.engineGain)
      .connect(this.busEngine)

    const exhaust = this._noiseBand(0.11, this.busEngine, 380, 0.8)
    this.exhaustBP = exhaust.filter
    this.exhaustGain = exhaust.gain

    this.pipe = ctx.createDelay(0.05)
    this.pipe.delayTime.value = 0.0035 // peaks every ~285 Hz
    this.pipeFB = ctx.createGain()
    this.pipeFB.gain.value = 0.42
    this.pipeDamp = ctx.createBiquadFilter()
    this.pipeDamp.type = 'lowpass'
    this.pipeDamp.frequency.value = 4200
    this.pipeMix = ctx.createGain()
    this.pipeMix.gain.value = 0.45
    this.tone.connect(this.pipe)
    this.pipe.connect(this.pipeDamp).connect(this.pipeFB).connect(this.pipe)
    this.pipe.connect(this.pipeMix).connect(this.engineGain)

    this.clatter = this._noiseSource(0.79)
    this.clatterBP = ctx.createBiquadFilter()
    this.clatterBP.type = 'bandpass'
    this.clatterBP.frequency.value = 4200
    this.clatterBP.Q.value = 1.4
    this.clatterAM = ctx.createGain()
    this.clatterAM.gain.value = 0.45
    this.camOsc = ctx.createOscillator()
    this.camOsc.setPeriodicWave(this.waves.rib)
    this.camOsc.frequency.value = 60
    this.camDepth = ctx.createGain()
    this.camDepth.gain.value = 0.55
    this.camOsc.connect(this.camDepth).connect(this.clatterAM.gain)
    this.camOsc.start()
    this.clatterGain = ctx.createGain()
    this.clatterGain.gain.value = 0
    this.clatter
      .connect(this.clatterBP)
      .connect(this.clatterAM)
      .connect(this.clatterGain)
      .connect(this.busEngine)

    const intake = this._noiseBand(0.63, this.busIntake, 1600, 1.1)
    this.intakeBP = intake.filter
    this.intakeGain = intake.gain

    // Warm, low-passed V6 idle bed that crossfades out as RPM or throttle rises.
    this.idleSrc = ctx.createBufferSource()
    this.idleSrc.buffer = makeIdleLoopBuffer(ctx)
    this.idleSrc.loop = true
    this.idleLP = ctx.createBiquadFilter()
    this.idleLP.type = 'lowpass'
    this.idleLP.frequency.value = 780
    this.idleLP.Q.value = 0.65
    this.idleGain = ctx.createGain()
    this.idleGain.gain.value = 0
    this.idleSrc
      .connect(this.idleLP)
      .connect(this.idleGain)
      .connect(this.busEngine)
    this.idleSrc.start()

    this.idleSub = ctx.createOscillator()
    this.idleSub.type = 'triangle'
    this.idleSub.frequency.value = 105
    this.idleSubLP = ctx.createBiquadFilter()
    this.idleSubLP.type = 'lowpass'
    this.idleSubLP.frequency.value = 210
    this.idleSubLP.Q.value = 0.7
    this.idleSubGain = ctx.createGain()
    this.idleSubGain.gain.value = 0
    this.idleSub
      .connect(this.idleSubLP)
      .connect(this.idleSubGain)
      .connect(this.busEngine)
    this.idleSub.start()
  }

  _buildTurbo(): void {
    const ctx = this.ctx!

    const turbo1 = makeOscillatorPair(ctx, {
      frequency: 1200,
      destination: this.busTurbo,
    })
    this.turbo1 = turbo1.osc
    this.turboGain = turbo1.gain
    const turbo2 = makeOscillatorPair(ctx, {
      frequency: 2420,
      destination: this.busTurbo,
    })
    this.turbo2 = turbo2.osc
    this.turbo2Gain = turbo2.gain
    const mguh = makeOscillatorPair(ctx, {
      frequency: 6000,
      destination: this.busTurbo,
    })
    this.mguh = mguh.osc
    this.mguhGain = mguh.gain

    // MGU-K deploys only while the battery pushes.
    this.mguk = ctx.createOscillator()
    this.mguk.type = 'sawtooth'
    this.mguk.frequency.value = 2000
    this.mgukBP = ctx.createBiquadFilter()
    this.mgukBP.type = 'bandpass'
    this.mgukBP.frequency.value = 2000
    this.mgukBP.Q.value = 6
    this.mgukGain = ctx.createGain()
    this.mgukGain.gain.value = 0
    this.mguk.connect(this.mgukBP).connect(this.mgukGain).connect(this.busTurbo)
    this.mguk.start()

    const rush = this._noiseBand(0.29, this.busTurbo, 3200, 8)
    this.rushBP = rush.filter
    this.rushGain = rush.gain
  }

  _buildGearbox(): void {
    const ctx = this.ctx!
    this.gearFinal = makeOscillatorPair(ctx, {
      type: 'triangle',
      frequency: 1200,
      destination: this.busGearbox,
    }) // final drive, tracks road speed
    this.gearCluster = makeOscillatorPair(ctx, {
      type: 'triangle',
      frequency: 3000,
      destination: this.busGearbox,
    }) // gear cluster, tracks engine speed
  }

  _buildTyres(): void {
    const ctx = this.ctx!

    const scrub = this._noiseBand(0.37, this.busTyre, 1300, 1.1)
    this.scrubBP = scrub.filter
    this.scrubGain = scrub.gain

    this.squeal = this._noiseSource(0.71)
    this.squealBP = ctx.createBiquadFilter()
    this.squealBP.type = 'bandpass'
    this.squealBP.frequency.value = 1000
    this.squealBP.Q.value = 16
    this.squealGain = ctx.createGain()
    this.squealGain.gain.value = 0
    this.squealAM = ctx.createGain()
    this.squealAM.gain.value = 1
    this.stickSlip = ctx.createOscillator()
    this.stickSlip.type = 'sawtooth'
    this.stickSlip.frequency.value = 38
    this.stickSlipDepth = ctx.createGain()
    this.stickSlipDepth.gain.value = 0.5
    this.stickSlip.connect(this.stickSlipDepth).connect(this.squealAM.gain)
    this.stickSlip.start()
    this.squeal
      .connect(this.squealBP)
      .connect(this.squealAM)
      .connect(this.squealGain)
      .connect(this.busTyre)

    const lock = this._noiseBand(0.17, this.busTyre, 1650, 1.6)
    this.lockBP = lock.filter
    this.lockGain = lock.gain

    const brake = this._noiseBand(0.83, this.busTyre, 2700, 22)
    this.brakeBP = brake.filter
    this.brakeGain = brake.gain
  }

  _buildSurfaces(): void {
    const ctx = this.ctx!

    this.ribOsc = ctx.createOscillator()
    this.ribOsc.setPeriodicWave(this.waves.rib)
    this.ribOsc.frequency.value = 40
    this.ribDepth = ctx.createGain()
    this.ribDepth.gain.value = 0.9
    this.ribOsc.connect(this.ribDepth)
    this.ribOsc.start()

    this.kerbNoise = this._noiseSource(0.47)
    this.kerbLP = ctx.createBiquadFilter()
    this.kerbLP.type = 'lowpass'
    this.kerbLP.frequency.value = 900
    this.kerbLP.Q.value = 0.9
    this.kerbAM = ctx.createGain()
    this.kerbAM.gain.value = 0.4
    this.ribDepth.connect(this.kerbAM.gain)
    this.kerbGain = ctx.createGain()
    this.kerbGain.gain.value = 0
    this.kerbNoise
      .connect(this.kerbLP)
      .connect(this.kerbAM)
      .connect(this.kerbGain)
      .connect(this.busSurface)

    const rough = this._noiseBand(0.91, this.busSurface, 1100, 0.6)
    this.roughBP = rough.filter
    this.roughGain = rough.gain
  }

  _buildAero(): void {
    const windLow = this._noiseBand(0.05, this.busWind, 240, 0.5)
    this.windLowBP = windLow.filter
    this.windLowGain = windLow.gain

    const windHi = this._noiseBand(0.59, this.busWind, 2200, 0.45)
    this.windHiBP = windHi.filter
    this.windHiGain = windHi.gain
  }

  _buildSpace(): void {
    const ctx = this.ctx!
    this.convA = ctx.createConvolver()
    this.convB = ctx.createConvolver()
    this.convA.normalize = false
    this.convB.normalize = false
    this.convA.buffer = makeImpulseResponse(ctx, {
      ...SPACES.open,
      seed: 'audio/ir/open',
    })
    this.convB.buffer = makeImpulseResponse(ctx, {
      ...SPACES.stands,
      seed: 'audio/ir/stands',
    })
    this._irCache = { open: this.convA.buffer, stands: this.convB.buffer }
    this._convSlot = 'A'
    this._spaceOf = { A: 'open', B: 'stands' }

    this.wetA = ctx.createGain()
    this.wetB = ctx.createGain()
    this.wetA.gain.value = 1
    this.wetB.gain.value = 0

    this.reverbReturn = ctx.createGain()
    this.reverbReturn.gain.value = 0.55

    this.reverbSend
      .connect(this.convA)
      .connect(this.wetA)
      .connect(this.reverbReturn)
    this.reverbSend
      .connect(this.convB)
      .connect(this.wetB)
      .connect(this.reverbReturn)
    this.reverbReturn.connect(this.airLP)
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

  _now(): number {
    return this.clockOverride ?? this.ctx!.currentTime
  }

  // -- transients ----------------------------------------------------------

  _burst({
    freq = 260,
    Q = 2,
    gain = 0.5,
    decay = 0.12,
    type = 'bandpass',
    at = 0,
    attack = 0.002,
    am = 0,
  }: BurstOptions = {}): void {
    if (!this._built) return
    const ctx = this.ctx!
    const t = this._now() + at
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    src.loop = true
    src.playbackRate.value = 0.8 + this._rng() * 0.5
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
      g.connect(vca).connect(this.busTransient)
    } else {
      g.connect(this.busTransient)
    }

    src.start(t, this._rng() * 1.8)
    src.stop(t + decay + 0.03)
  }

  _thump({
    freq = 90,
    gain = 0.35,
    decay = 0.1,
    at = 0,
    type = 'sine',
  }: ThumpOptions = {}): void {
    if (!this._built) return
    const ctx = this.ctx!
    const t = this._now() + at
    const o = ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(freq * 1.9, t)
    o.frequency.exponentialRampToValueAtTime(freq, t + decay * 0.7)
    const g = ctx.createGain()
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay)
    o.connect(g).connect(this.busTransient)
    o.start(t)
    o.stop(t + decay + 0.02)
  }

  playShift(dir = 1, rpmNorm = 0.8): void {
    if (!this._built) return
    if (dir > 0) {
      this._thump({
        freq: 240 + rpmNorm * 200,
        gain: 0.22,
        decay: 0.045,
        type: 'square',
      })
      this._burst({
        freq: 2600 + rpmNorm * 1800,
        Q: 2.2,
        gain: 0.16,
        decay: 0.075,
      })
      this._burst({ freq: 620, Q: 1.1, gain: 0.1, decay: 0.05, at: 0.012 })
    } else {
      this._thump({ freq: 180, gain: 0.2, decay: 0.05, type: 'square' })
      this._burst({ freq: 340, Q: 1.2, gain: 0.3, decay: 0.16 })
      this._burst({ freq: 1500, Q: 5, gain: 0.2, decay: 0.09, at: 0.045 })
      this._burst({ freq: 900, Q: 3, gain: 0.14, decay: 0.06, at: 0.1 })
    }
  }

  playKerb(intensity = 1): void {
    const i = clamp(intensity, 0, 1)
    this._thump({ freq: 62, gain: 0.3 * i, decay: 0.11 })
    this._burst({ freq: 520, Q: 0.9, gain: 0.18 * i, decay: 0.07 })
  }

  playGravel(intensity = 1): void {
    this._burst({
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

    this._updateListener(dt, t)
    this._updateMixMode()
    this._updateEngine(dt, t)
    this._updateDriveline(t)
    this._updateTyres(t)
    this._updateSurfaces(dt, t)
    this._updateAero(t)
    this._updateOpponents(dt, t)
    this._updateSpace()
  }

  _updateListener(dt: number, t: number): void {
    const cam = this.world?.camera
    const L = this.ctx!.listener
    if (!cam || !L) return
    const e = cam.matrixWorld.elements
    const x = e[12]
    const y = e[13]
    const z = e[14]
    if (this._hasListener && dt > 1e-5) {
      this._lvx = (x - this._lx) / dt
      this._lvy = (y - this._ly) / dt
      this._lvz = (z - this._lz) / dt
    }
    this._lx = x
    this._ly = y
    this._lz = z
    this._hasListener = true

    const fx = -e[8]
    const fy = -e[9]
    const fz = -e[10]
    const ux = e[4]
    const uy = e[5]
    const uz = e[6]
    if (L.positionX) {
      L.positionX.setTargetAtTime(x, t, 0.01)
      L.positionY.setTargetAtTime(y, t, 0.01)
      L.positionZ.setTargetAtTime(z, t, 0.01)
      L.forwardX.setTargetAtTime(fx, t, 0.02)
      L.forwardY.setTargetAtTime(fy, t, 0.02)
      L.forwardZ.setTargetAtTime(fz, t, 0.02)
      L.upX.setTargetAtTime(ux, t, 0.02)
      L.upY.setTargetAtTime(uy, t, 0.02)
      L.upZ.setTargetAtTime(uz, t, 0.02)
    } else {
      L.setPosition(x, y, z)
      L.setOrientation(fx, fy, fz, ux, uy, uz)
    }
  }

  _updateMixMode(): void {
    const mode = this.world?.rig?.mode
    if (!mode) return
    const want = MODE_TO_MIX[mode] ?? 'chase'
    if (want !== this.mix) this.setMix(want)
  }

  _updateEngine(dt: number, t: number): void {
    const v = this.vehicle!
    const cfg = v.cfg ?? { redline: 15000 }
    const rpm = v.rpm ?? 0
    const rpmN = clamp(rpm / cfg.redline, 0, 1.08)
    const load = clamp(v.controls?.throttle ?? 0, 0, 1)
    const decel = clamp(-(v.gLong ?? 0), 0, 3)

    // A 720 deg cycle spans two crank revolutions, so frequency is rpm / 120.
    const cycle = clamp(rpm / 120, 12, 160)
    const set = rampTo(t)
    set(this.oscLow.osc.frequency, cycle, 0.012)
    set(this.oscMid.osc.frequency, cycle, 0.012)
    set(this.oscHigh.osc.frequency, cycle, 0.012)
    set(this.halfOrder.frequency, cycle * 3, 0.02) // 1.5 order = fire/2
    set(this.jitter.gain, cycle * 0.004, 0.08) // +-0.4% of crank speed
    set(this.camOsc.frequency, cycle, 0.02) // camshaft = cycle rate

    const wLow = 1 - smoothstep(0.2, 0.58, rpmN)
    const wHigh = smoothstep(0.42, 0.94, rpmN)
    const wMid = clamp(1 - wLow - wHigh, 0, 1) + 0.18
    const norm = 1 / (wLow + wMid + wHigh)
    set(this.oscLow.gain.gain, wLow * norm, 0.06)
    set(this.oscMid.gain.gain, wMid * norm, 0.06)
    set(this.oscHigh.gain.gain, wHigh * norm, 0.06)

    const overrun =
      (1 - load) * smoothstep(0.22, 0.5, rpmN) * clamp(0.35 + decel * 0.5, 0, 1)
    // Half-order harmonic stays present on throttle but comes forward only off-throttle.
    set(
      this.halfGain.gain,
      (0.028 + overrun * 0.075) * (0.5 + rpmN * 0.5),
      0.06,
    )

    set(this.drive.gain, 0.55 + load * 2.1 + rpmN * 1.15, 0.05)

    // Blend smoothly between the warm idle bed and the full synth engine voice.
    const idleRpmFade = 1 - smoothstep(0.28, 0.46, rpmN)
    const idleLoadFade = 1 - smoothstep(0.05, 0.42, load)
    const idleBlend = idleRpmFade * idleLoadFade

    // Two-rate organic idle undulation (slow breathing + gentle combustion lope)
    // so the parked idle feels alive rather than a static drone.
    const breath =
      0.6 * Math.sin(this._t * 0.85 * Math.PI * 2) +
      0.4 * Math.sin(this._t * 1.37 * Math.PI * 2 + 1.1)
    const lope = Math.sin(this._t * 4.1 * Math.PI * 2 + breath * 0.5)
    const pitchDrift = 1 + idleBlend * (breath * 0.018 + lope * 0.008)
    const ampDrift = 1 + idleBlend * (breath * 0.16 + lope * 0.08)
    const lpDrift = idleBlend * (breath * 65 + lope * 30)

    set(
      this.idleSrc.playbackRate,
      clamp((rpm / IDLE_REF_RPM) * pitchDrift, 0.5, 2.0),
      0.03,
    )
    set(
      this.idleLP.frequency,
      Math.max(260, 480 + load * 420 + rpmN * 240 + lpDrift),
      0.06,
    )
    set(
      this.idleGain.gain,
      idleBlend * 0.11 * (0.85 + 0.15 * load) * ampDrift,
      0.06,
    )
    set(this.idleSub.frequency, cycle * 3 * pitchDrift, 0.03)
    set(this.idleSubGain.gain, idleBlend * 0.045 * ampDrift, 0.06)

    const core =
      (0.085 + 0.48 * Math.pow(rpmN, 0.8)) *
      (0.34 + 0.66 * load) *
      (1 - idleBlend * 0.97)
    set(this.engineGain.gain, core, 0.035)

    set(this.resBody.frequency, 330 + rpmN * 300, 0.06)
    this.resBody.gain.setTargetAtTime(5.0 + load * 5.0, t, 0.08)
    set(this.resAirbox.frequency, 1150 + rpmN * 1700, 0.05)
    this.resAirbox.Q.setTargetAtTime(1.3 + load * 1.9, t, 0.08)
    this.resAirbox.gain.setTargetAtTime(1.0 + load * 6.5, t, 0.06)
    const rawTone = (2200 + rpmN * 9500) * (0.42 + load * 0.58)
    set(this.tone.frequency, lerp(rawTone, 1100, idleBlend * 0.6), 0.045)

    set(
      this.exhaustGain.gain,
      ((0.02 + rpmN * 0.045) * (0.45 + load * 0.55) + overrun * 0.055) *
        (1 - idleBlend * 0.7),
      0.05,
    )
    set(
      this.exhaustBP.frequency,
      (240 + rpmN * 700) * (1 - overrun * 0.45),
      0.06,
    )
    set(
      this.clatterGain.gain,
      (0.006 + rpmN * 0.022) *
        (0.55 + load * 0.45) *
        (1 - idleBlend * 0.95),
      0.06,
    )
    set(this.clatterBP.frequency, 3200 + rpmN * 2600, 0.08)
    set(this.intakeGain.gain, (0.012 + rpmN * 0.055) * load * load, 0.05)
    set(this.intakeBP.frequency, 1200 + rpmN * 2400, 0.05)

    // --- rev limiter: audio-rate ignition cut ------------------------------
    const atLimit =
      clamp((rpm - cfg.redline * 0.982) / (cfg.redline * 0.022), 0, 1) * load
    set(this.limiterOsc.frequency, 52 + atLimit * 14, 0.03)
    set(this.limiterDepth.gain, atLimit * 0.92, 0.012)

    // --- turbo / MGU-H -----------------------------------------------------
    const boostTarget = load * (0.22 + 0.78 * smoothstep(0.15, 0.85, rpmN))
    const tau = boostTarget > this._boost ? 0.28 : 0.55
    this._boost = lerp(this._boost, boostTarget, 1 - Math.exp(-dt / tau))
    const spool = clamp(this._boost, 0, 1)
    const blade = 1050 + spool * 5300
    set(this.turbo1.frequency, blade, 0.05)
    set(this.turbo2.frequency, blade * 2.02, 0.05)
    set(this.turboGain.gain, Math.pow(spool, 1.4) * 0.048, 0.06)
    set(this.turbo2Gain.gain, Math.pow(spool, 1.8) * 0.022, 0.06)
    set(this.mguh.frequency, 3600 + spool * 7200, 0.06)
    set(this.mguhGain.gain, Math.pow(spool, 2.0) * 0.014, 0.07)
    set(this.rushBP.frequency, blade, 0.05)
    set(this.rushGain.gain, spool * 0.03, 0.06)

    // MGU-K deploy: 8 x crank order, present only while energy is going in.
    const deploying =
      (v.controls?.ers || load > 0.9) && (v.ers ?? 0) > 0 && rpm > 5000 ? 1 : 0
    this._ersBlend = lerp(this._ersBlend, deploying, 1 - Math.exp(-dt * 6))
    const mgukF = clamp((rpm / 60) * 8, 200, 12000)
    set(this.mguk.frequency, mgukF, 0.04)
    set(this.mgukBP.frequency, mgukF, 0.04)
    set(this.mgukGain.gain, this._ersBlend * 0.02 * (0.4 + rpmN * 0.6), 0.08)

    if (
      load < 0.12 &&
      this._boost > 0.34 &&
      this._t - (this._lastGate ?? -9) > 0.35
    ) {
      this._lastGate = this._t
      this._burst({
        freq: 2900,
        Q: 7,
        gain: 0.2,
        decay: 0.26,
        am: 38 + this._rng() * 26,
      })
      this._boost *= 0.35
    }

    // --- overrun crackle ---------------------------------------------------
    this._popTimer -= dt
    if (overrun > 0.25 && this._popTimer <= 0) {
      const rate = 3 + overrun * 16
      this._popTimer = (0.35 + this._rng() * 0.9) / rate
      const hot = this._rng()
      if (hot > 0.86) {
        this._burst({
          freq: 260 + this._rng() * 180,
          Q: 0.9,
          gain: 0.26 * overrun,
          decay: 0.13,
        })
        this._thump({ freq: 74, gain: 0.14 * overrun, decay: 0.08 })
      } else {
        this._burst({
          freq: 700 + this._rng() * 1700,
          Q: 2.5 + this._rng() * 5,
          gain: 0.1 * overrun,
          decay: 0.035 + this._rng() * 0.04,
        })
      }
    }

    // --- gear changes ------------------------------------------------------
    const gear = v.gear ?? 1
    if (gear !== this._lastGear) {
      this.playShift(gear > this._lastGear ? 1 : -1, rpmN)
      this._lastGear = gear
    }
    const drs = !!v.drsActive
    if (drs !== this._lastDrs) {
      this._thump({
        freq: drs ? 150 : 110,
        gain: drs ? 0.16 : 0.24,
        decay: 0.06,
        type: 'square',
      })
      this._burst({
        freq: drs ? 1900 : 1300,
        Q: 1.6,
        gain: drs ? 0.09 : 0.14,
        decay: 0.05,
      })
      this._lastDrs = drs
    }

    this._load = load
  }

  _updateDriveline(t: number): void {
    const v = this.vehicle!
    const speed = v.speed ?? 0
    const set = rampTo(t)
    const wheelR = v.cfg?.wheelRadius ?? 0.36

    const wheelRps = speed / (2 * Math.PI * wheelR)
    const finalMesh = clamp(wheelRps * 38, 40, 9000)
    const clusterMesh = clamp(((v.rpm ?? 0) / 60) * 17, 60, 11000)
    set(this.gearFinal.osc.frequency, finalMesh, 0.03)
    set(this.gearCluster.osc.frequency, clusterMesh, 0.03)

    const drive = 0.62 + 0.38 * this._load!
    const speedUp = clamp(speed / 24, 0, 1)
    set(this.gearFinal.gain.gain, 0.02 * drive * speedUp, 0.06)
    set(this.gearCluster.gain.gain, 0.013 * drive * speedUp, 0.06)
  }

  _updateTyres(t: number): void {
    const v = this.vehicle!
    const set = rampTo(t)
    const sa = v.slipAngle ?? [0, 0, 0, 0]
    const sr = v.slipRatio ?? [0, 0, 0, 0]
    const lk = v.lockup ?? [0, 0, 0, 0]
    const speed = v.speed ?? 0

    const slipF = (Math.abs(sa[0]) + Math.abs(sa[1])) * 0.5
    const slipR = (Math.abs(sa[2]) + Math.abs(sa[3])) * 0.5
    const slipLat = Math.max(slipF, slipR)
    const slipLong = Math.max(
      Math.abs(sr[0]),
      Math.abs(sr[1]),
      Math.abs(sr[2]),
      Math.abs(sr[3]),
    )
    // ~3.2 deg of slip is where a real slick starts to talk.
    const scrub01 = clamp(
      (Math.max(slipLat, slipLong * 0.55) - 0.056) / 0.16,
      0,
      1,
    )
    const moving = clamp(speed / 14, 0, 1)

    set(this.scrubGain.gain, scrub01 * 0.085 * moving, 0.05)
    set(this.scrubBP.frequency, 1050 + scrub01 * 1200, 0.06)

    const squeal = Math.pow(scrub01, 1.6) * moving
    set(this.squealGain.gain, squeal * 0.075, 0.05)
    set(
      this.squealBP.frequency,
      780 + scrub01 * 1150 + (slipR > slipF ? 180 : 0),
      0.05,
    )
    this.squealBP.Q.setTargetAtTime(9 + squeal * 16, t, 0.08)
    set(
      this.stickSlip.frequency,
      24 + scrub01 * 62 + clamp(speed / 3, 0, 24),
      0.06,
    )
    set(this.stickSlipDepth.gain, 0.25 + squeal * 0.45, 0.06)

    const lock01 = Math.max(lk[0], lk[1], lk[2], lk[3])
    set(this.lockGain.gain, clamp(lock01 * 1.4, 0, 1) * 0.075 * moving, 0.04)
    set(this.lockBP.frequency, 1450 + lock01 * 900, 0.05)

    const bt = v.brakeTemp ?? [300, 300, 300, 300]
    const hot = clamp((Math.max(bt[0], bt[1], bt[2], bt[3]) - 340) / 480, 0, 1)
    const brake = clamp(v.controls?.brake ?? 0, 0, 1)
    const shriek =
      brake *
      hot *
      (0.3 + 0.7 * clamp(1 - speed / 72, 0, 1)) *
      clamp(speed / 6, 0, 1)
    set(this.brakeGain.gain, shriek * 0.045, 0.06)
    set(
      this.brakeBP.frequency,
      2350 + clamp(1 - speed / 80, 0, 1) * 1000 + hot * 350,
      0.08,
    )
  }

  _updateSurfaces(dt: number, t: number): void {
    const v = this.vehicle!
    const set = rampTo(t)
    const speed = v.speed ?? 0
    const hw = this.world?.circuit?.halfWidth ?? 6.7
    const lat = Math.abs(v.trackLateral ?? 0)
    const off = lat - hw

    const onKerb = off > -0.35 && off < 1.5 && speed > 3
    const ribF = clamp(speed / 0.24, 6, 240)
    set(this.ribOsc.frequency, ribF, 0.02)
    set(this.kerbGain.gain, onKerb ? clamp(speed / 12, 0, 1) * 0.16 : 0, 0.04)
    set(this.kerbLP.frequency, 400 + clamp(speed / 60, 0, 1) * 1400, 0.06)
    if (onKerb && !this._onKerb) this.playKerb(clamp(speed / 45, 0.3, 1))
    this._onKerb = onKerb

    const grass =
      clamp((off - 1.4) / 1.2, 0, 1) * (1 - clamp((off - 5.0) / 1.5, 0, 1))
    const gravel = clamp((off - 5.2) / 1.6, 0, 1)
    const rough = Math.max(grass * 0.55, gravel) * clamp(speed / 18, 0, 1)
    set(this.roughGain.gain, rough * 0.13, 0.05)
    set(this.roughBP.frequency, gravel > grass ? 1500 : 3000, 0.08)
    this.roughBP.Q.setTargetAtTime(gravel > grass ? 0.5 : 1.1, t, 0.1)

    this._grainTimer -= dt
    if (gravel > 0.2 && speed > 6 && this._grainTimer <= 0) {
      this._grainTimer = (0.6 + this._rng()) / (4 + gravel * 22)
      this.playGravel(
        gravel * clamp(speed / 30, 0.2, 1) * (0.4 + this._rng() * 0.6),
      )
    }
  }

  _updateAero(t: number): void {
    const v = this.vehicle!
    const set = rampTo(t)
    const speed = v.speed ?? 0
    const q = clamp(speed / 92, 0, 1.15)
    const wind = q * q
    set(this.windLowGain.gain, wind * 0.05, 0.08)
    set(this.windLowBP.frequency, 170 + wind * 240, 0.1)
    set(this.windHiGain.gain, wind * 0.042, 0.08)
    set(this.windHiBP.frequency, 1500 + wind * 2100, 0.1)
  }

  // -- opponents -----------------------------------------------------------

  _updateOpponents(dt: number, t: number): void {
    const cars = this.world?.field?.cars
    const voices = this.voices
    if (!cars || !voices?.length || !this._hasListener) return

    const order = this._order
    let n = 0
    for (const c of cars) {
      if (c.vehicle === this.vehicle) continue
      const p = c.vehicle.position
      const dx = p.x - this._lx
      const dy = p.y - this._ly
      const dz = p.z - this._lz
      const slot = order[n] ?? (order[n] = { c: null, d2: 0 })
      slot.c = c
      slot.d2 = dx * dx + dy * dy + dz * dz
      n++
    }
    order.length = n
    order.sort((a, b) => a.d2 - b.d2)

    for (let i = 0; i < voices.length; i++) {
      const voice = voices[i]
      const pick = order[i]
      if (!pick || !pick.c || pick.d2 > 360 * 360) {
        voice.car = null
        voice.silence(t)
        continue
      }
      if (voice.car !== pick.c) {
        voice.car = pick.c
        voice.gain.gain.cancelScheduledValues(t)
        voice.gain.gain.setValueAtTime(0, t)
        voice._hasPrev = false
      }
      this._updateVoice(voice, pick.c.vehicle, Math.sqrt(pick.d2), dt, t)
    }
  }

  _updateVoice(
    voice: CarVoice,
    v: VehicleLike,
    dist: number,
    dt: number,
    t: number,
  ): void {
    const p = v.position
    voice.setPosition(t, p.x, p.y + 0.5, p.z)

    let vx = 0
    let vy = 0
    let vz = 0
    if (voice._hasPrev && dt > 1e-5) {
      vx = (p.x - voice._px) / dt
      vy = (p.y - voice._py) / dt
      vz = (p.z - voice._pz) / dt
    }
    voice._px = p.x
    voice._py = p.y
    voice._pz = p.z
    voice._hasPrev = true

    const inv = 1 / Math.max(dist, 0.5)
    const nx = (p.x - this._lx) * inv
    const ny = (p.y - this._ly) * inv
    const nz = (p.z - this._lz) * inv
    const vSrc = vx * nx + vy * ny + vz * nz // +ve = receding
    const vLis = this._lvx * nx + this._lvy * ny + this._lvz * nz
    const doppler = clamp(
      (SPEED_OF_SOUND + vLis) / Math.max(40, SPEED_OF_SOUND + vSrc),
      0.55,
      1.9,
    )

    const cfg = v.cfg ?? { redline: 15000 }
    const rpmN = clamp((v.rpm ?? 0) / cfg.redline, 0, 1.08)
    const load = clamp(v.controls?.throttle ?? 0, 0, 1)
    const cycle = clamp((v.rpm ?? 0) / 120, 12, 160) * doppler
    const set = rampTo(t)

    set(voice.osc.frequency, cycle, 0.02)
    set(voice.oscGain.gain, (0.16 + rpmN * 0.55) * (0.35 + load * 0.65), 0.05)

    set(voice.turboOsc.frequency, (1050 + rpmN * load * 5300) * doppler, 0.06)
    set(voice.turboGain.gain, rpmN * load * 0.05, 0.07)

    set(voice.exhaustBP.frequency, (260 + rpmN * 620) * doppler, 0.06)
    set(voice.exhaustGain.gain, (0.05 + rpmN * 0.1) * (0.4 + load * 0.6), 0.06)

    const sa = v.slipAngle ?? [0, 0, 0, 0]
    const scrub = clamp(
      (Math.max(Math.abs(sa[0]), Math.abs(sa[2])) - 0.056) / 0.16,
      0,
      1,
    )
    set(voice.tyreBP.frequency, (900 + scrub * 1100) * doppler, 0.06)
    set(
      voice.tyreGain.gain,
      scrub * 0.1 * clamp((v.speed ?? 0) / 14, 0, 1),
      0.05,
    )

    let occluded = false
    for (const b of this._occBoxes) {
      if (
        segmentHitsBox(this._lx, this._ly, this._lz, p.x, p.y + 0.5, p.z, b)
      ) {
        occluded = true
        break
      }
    }
    const air = 20000 * Math.exp(-dist / 140) + 1200
    set(
      voice.lp.frequency,
      occluded ? Math.min(air, 780) : air,
      occluded ? 0.06 : 0.12,
    )
    set(voice.gain.gain, occluded ? 0.4 : 1.0, 0.08)
    set(voice.send.gain, clamp(0.12 + dist / 220, 0.12, 0.6), 0.15)
  }

  // -- reverb space --------------------------------------------------------

  _updateSpace(): void {
    if (!this.world || this._t - (this._spaceCheck ?? -9) < 0.25) return
    this._spaceCheck = this._t

    const env = this.world.environment
    const v = this.vehicle
    if (env && v && env.pitFrom !== undefined && env.pitTo !== undefined) {
      const s = v.trackS ?? 0
      const inS =
        env.pitFrom < env.pitTo
          ? s >= env.pitFrom && s <= env.pitTo
          : s >= env.pitFrom || s <= env.pitTo
      const hw = this.world.circuit?.halfWidth ?? 6.7
      if (inS && (v.trackLateral ?? 0) < -(hw + 2)) {
        this.setSpace('pit', 1)
        return
      }
    }

    // Otherwise nearby grandstand walls within ~34 m imply early reflections.
    let near = Infinity
    for (const b of this._occBoxes) {
      const dx = Math.max(b.x0 - this._lx, 0, this._lx - b.x1)
      const dz = Math.max(b.z0 - this._lz, 0, this._lz - b.z1)
      const d = Math.hypot(dx, dz)
      if (d < near) near = d
    }
    const enclosed = clamp(1 - near / 34, 0, 1)
    this.setSpace(enclosed > 0.55 ? 'stands' : 'open', 0.35 + enclosed * 0.9)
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
