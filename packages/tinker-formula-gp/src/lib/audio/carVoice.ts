import type { EngineAudioContext, FieldCarLike, WaveSet } from './types'

export interface CarVoiceHost {
  ctx: EngineAudioContext | null
  waves: WaveSet
  busOpponents: GainNode
  reverbSend: GainNode
  _noiseBand(
    offset: number,
    destination: AudioNode,
    freq: number,
    Q: number,
  ): {
    source: AudioBufferSourceNode
    filter: BiquadFilterNode
    gain: GainNode
  }
}

export class CarVoice {
  car: FieldCarLike | null
  _px: number
  _py: number
  _pz: number
  _hasPrev: boolean
  osc: OscillatorNode
  oscGain: GainNode
  turboOsc: OscillatorNode
  turboGain: GainNode
  exhaust: AudioBufferSourceNode
  exhaustBP: BiquadFilterNode
  exhaustGain: GainNode
  tyre: AudioBufferSourceNode
  tyreBP: BiquadFilterNode
  tyreGain: GainNode
  lp: BiquadFilterNode
  gain: GainNode
  panner: PannerNode
  send: GainNode

  constructor(audio: CarVoiceHost, index: number) {
    const ctx = audio.ctx!
    this.car = null
    this._px = 0
    this._py = 0
    this._pz = 0
    this._hasPrev = false

    this.lp = ctx.createBiquadFilter()
    this.lp.type = 'lowpass'
    this.lp.frequency.value = 18000
    this.lp.Q.value = 0.4

    this.osc = ctx.createOscillator()
    this.osc.setPeriodicWave(audio.waves.mid)
    this.osc.frequency.value = 100
    this.oscGain = ctx.createGain()
    this.oscGain.gain.value = 0

    this.turboOsc = ctx.createOscillator()
    this.turboOsc.type = 'sine'
    this.turboOsc.frequency.value = 2000
    this.turboGain = ctx.createGain()
    this.turboGain.gain.value = 0

    const exhaust = audio._noiseBand(index * 0.31 + 0.07, this.lp, 420, 0.9)
    this.exhaust = exhaust.source
    this.exhaustBP = exhaust.filter
    this.exhaustGain = exhaust.gain

    const tyre = audio._noiseBand(index * 0.53 + 0.41, this.lp, 1400, 3.0)
    this.tyre = tyre.source
    this.tyreBP = tyre.filter
    this.tyreGain = tyre.gain

    this.gain = ctx.createGain()
    this.gain.gain.value = 0

    this.panner = ctx.createPanner()
    this.panner.panningModel = 'equalpower'
    this.panner.distanceModel = 'inverse'
    this.panner.refDistance = 9
    this.panner.maxDistance = 600
    this.panner.rolloffFactor = 1.15
    this.panner.coneInnerAngle = 360

    this.send = ctx.createGain()
    this.send.gain.value = 0.25

    this.osc.connect(this.oscGain).connect(this.lp)
    this.turboOsc.connect(this.turboGain).connect(this.lp)
    this.lp.connect(this.gain).connect(this.panner).connect(audio.busOpponents)
    this.gain.connect(this.send).connect(audio.reverbSend)

    this.osc.start()
    this.turboOsc.start()
  }

  setPosition(t: number, x: number, y: number, z: number): void {
    const p = this.panner
    if (p.positionX) {
      p.positionX.setTargetAtTime(x, t, 0.015)
      p.positionY.setTargetAtTime(y, t, 0.015)
      p.positionZ.setTargetAtTime(z, t, 0.015)
    } else {
      p.setPosition(x, y, z)
    }
  }

  silence(t: number): void {
    this.gain.gain.setTargetAtTime(0, t, 0.02)
  }

  dispose(): void {
    try {
      this.osc.stop()
      this.turboOsc.stop()
      this.exhaust.stop()
      this.tyre.stop()
    } catch {}
  }
}
