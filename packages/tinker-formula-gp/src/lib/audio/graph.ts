import { SPACES } from './types'
import {
  driveCurve,
  firingWave,
  makeIdleLoopBuffer,
  makeImpulseResponse,
  makeNoiseBuffer,
  makeOscillatorPair,
  pulseWave,
  softClipCurve,
} from './dsp'
import { CarVoice } from './carVoice'
import type { EngineAudio } from './index'

export function build(audio: EngineAudio): void {
  audio._built = true
  const ctx = audio.ctx!

  audio.noiseBuffer = makeNoiseBuffer(ctx)
  audio.waves = {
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

  buildMaster(audio)
  buildEngine(audio)
  buildTurbo(audio)
  buildGearbox(audio)
  buildTyres(audio)
  buildSurfaces(audio)
  buildAero(audio)
  buildSpace(audio)

  const voices: CarVoice[] = []
  for (let i = 0; i < audio.voiceCount; i++) voices.push(new CarVoice(audio, i))
  audio.voices = voices

  audio.setMix(audio.mix, true)
}

export function noiseSource(
  audio: EngineAudio,
  offset = 0,
): AudioBufferSourceNode {
  const src = audio.ctx!.createBufferSource()
  src.buffer = audio.noiseBuffer
  src.loop = true
  src.start(0, (offset % 1) * 1.9)
  return src
}

export function noiseBand(
  audio: EngineAudio,
  offset: number,
  bus: AudioNode,
  frequency: number,
  q: number,
): {
  source: AudioBufferSourceNode
  filter: BiquadFilterNode
  gain: GainNode
} {
  const ctx = audio.ctx!
  const source = noiseSource(audio, offset)
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = frequency
  filter.Q.value = q
  const gain = ctx.createGain()
  gain.gain.value = 0
  source.connect(filter).connect(gain).connect(bus)
  return { source, filter, gain }
}

export function buildMaster(audio: EngineAudio): void {
  const ctx = audio.ctx!

  audio.master = ctx.createGain()
  audio.master.gain.value = audio.masterVolume
  audio.master.connect(ctx.destination)

  audio.softClip = ctx.createWaveShaper()
  audio.softClip.curve = softClipCurve()
  audio.softClip.oversample = '4x'
  audio.softClip.connect(audio.master)

  audio.comp = ctx.createDynamicsCompressor()
  audio.comp.threshold.value = -5
  audio.comp.knee.value = 8
  audio.comp.ratio.value = 5
  audio.comp.attack.value = 0.004
  audio.comp.release.value = 0.22
  audio.comp.connect(audio.softClip)

  audio.airLP = ctx.createBiquadFilter()
  audio.airLP.type = 'lowpass'
  audio.airLP.frequency.value = 12000
  audio.airLP.Q.value = 0.5
  audio.airLP.connect(audio.comp)

  audio.mixBus = ctx.createGain()
  audio.mixBus.gain.value = 1
  audio.mixBus.connect(audio.airLP)

  audio.reverbSend = ctx.createGain()
  audio.reverbSend.gain.value = 1

  const powertrainPresence = ctx.createBiquadFilter()
  powertrainPresence.type = 'peaking'
  powertrainPresence.frequency.value = 3100
  powertrainPresence.Q.value = 0.75
  powertrainPresence.gain.value = -4

  const powertrainTreble = ctx.createBiquadFilter()
  powertrainTreble.type = 'highshelf'
  powertrainTreble.frequency.value = 4400
  powertrainTreble.gain.value = -8
  powertrainPresence.connect(powertrainTreble).connect(audio.mixBus)

  const bus = (send: number, soften = false): GainNode => {
    const n = ctx.createGain()
    n.gain.value = 1
    let output: AudioNode = n
    if (soften && send > 0) {
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 4200
      filter.Q.value = 0.5
      n.connect(filter)
      output = filter
    }
    output.connect(soften ? powertrainPresence : audio.mixBus)
    if (send > 0) {
      const s = ctx.createGain()
      s.gain.value = send
      output.connect(s).connect(audio.reverbSend)
    }
    return n
  }
  audio.busEngine = bus(0.9, true)
  audio.busIntake = bus(0.5, true)
  audio.busTurbo = bus(0.7, true)
  audio.busGearbox = bus(0.4, true)
  audio.busTyre = bus(0.6)
  audio.busSurface = bus(0.5)
  audio.busWind = bus(0)
  audio.busOpponents = bus(0, true) // voices add their own distance-scaled send
  audio.busTransient = bus(1.0)
}

export function buildEngine(audio: EngineAudio): void {
  const ctx = audio.ctx!

  audio.oscLow = makeOscillatorPair(ctx, { wave: audio.waves.low })
  audio.oscMid = makeOscillatorPair(ctx, { wave: audio.waves.mid })
  audio.oscHigh = makeOscillatorPair(ctx, { wave: audio.waves.high })

  audio.jitterSrc = noiseSource(audio, 0.13)
  audio.jitterLP = ctx.createBiquadFilter()
  audio.jitterLP.type = 'lowpass'
  audio.jitterLP.frequency.value = 22
  audio.jitterLP.Q.value = 0.7
  audio.jitter = ctx.createGain()
  audio.jitter.gain.value = 0
  audio.jitterSrc.connect(audio.jitterLP).connect(audio.jitter)
  audio.jitter.connect(audio.oscLow.osc.frequency)
  audio.jitter.connect(audio.oscMid.osc.frequency)
  audio.jitter.connect(audio.oscHigh.osc.frequency)

  const halfOrder = makeOscillatorPair(ctx, {
    type: 'triangle',
    frequency: 60,
  })
  audio.halfOrder = halfOrder.osc
  audio.halfGain = halfOrder.gain

  const limiter = makeOscillatorPair(ctx, {
    wave: audio.waves.cut,
    frequency: 58,
  })
  audio.limiterOsc = limiter.osc
  audio.limiterDepth = limiter.gain

  audio.gate = ctx.createGain()
  audio.gate.gain.value = 1
  audio.limiterDepth.connect(audio.gate.gain)

  audio.drive = ctx.createGain()
  audio.drive.gain.value = 1

  audio.shaper = ctx.createWaveShaper()
  audio.shaper.curve = driveCurve()
  audio.shaper.oversample = '2x'

  audio.dcBlock = ctx.createBiquadFilter()
  audio.dcBlock.type = 'highpass'
  audio.dcBlock.frequency.value = 46
  audio.dcBlock.Q.value = 0.7

  audio.resBody = ctx.createBiquadFilter()
  audio.resBody.type = 'peaking'
  audio.resBody.frequency.value = 340
  audio.resBody.Q.value = 1.5
  audio.resBody.gain.value = 4

  audio.resAirbox = ctx.createBiquadFilter()
  audio.resAirbox.type = 'peaking'
  audio.resAirbox.frequency.value = 1500
  audio.resAirbox.Q.value = 1.3
  audio.resAirbox.gain.value = 2

  audio.tone = ctx.createBiquadFilter()
  audio.tone.type = 'lowpass'
  audio.tone.frequency.value = 6000
  audio.tone.Q.value = 0.8

  audio.engineGain = ctx.createGain()
  audio.engineGain.gain.value = 0

  audio.oscLow.gain.connect(audio.gate)
  audio.oscMid.gain.connect(audio.gate)
  audio.oscHigh.gain.connect(audio.gate)
  audio.halfGain.connect(audio.gate)
  audio.gate
    .connect(audio.drive)
    .connect(audio.shaper)
    .connect(audio.dcBlock)
    .connect(audio.resBody)
    .connect(audio.resAirbox)
    .connect(audio.tone)
    .connect(audio.engineGain)
    .connect(audio.busEngine)

  const exhaust = noiseBand(audio, 0.11, audio.busEngine, 380, 0.8)
  audio.exhaustBP = exhaust.filter
  audio.exhaustGain = exhaust.gain

  audio.pipe = ctx.createDelay(0.05)
  audio.pipe.delayTime.value = 0.0035 // peaks every ~285 Hz
  audio.pipeFB = ctx.createGain()
  audio.pipeFB.gain.value = 0.42
  audio.pipeDamp = ctx.createBiquadFilter()
  audio.pipeDamp.type = 'lowpass'
  audio.pipeDamp.frequency.value = 4200
  audio.pipeMix = ctx.createGain()
  audio.pipeMix.gain.value = 0.45
  audio.tone.connect(audio.pipe)
  audio.pipe.connect(audio.pipeDamp).connect(audio.pipeFB).connect(audio.pipe)
  audio.pipe.connect(audio.pipeMix).connect(audio.engineGain)

  audio.clatter = noiseSource(audio, 0.79)
  audio.clatterBP = ctx.createBiquadFilter()
  audio.clatterBP.type = 'bandpass'
  audio.clatterBP.frequency.value = 4200
  audio.clatterBP.Q.value = 1.4
  audio.clatterAM = ctx.createGain()
  audio.clatterAM.gain.value = 0.45
  audio.camOsc = ctx.createOscillator()
  audio.camOsc.setPeriodicWave(audio.waves.rib)
  audio.camOsc.frequency.value = 60
  audio.camDepth = ctx.createGain()
  audio.camDepth.gain.value = 0.55
  audio.camOsc.connect(audio.camDepth).connect(audio.clatterAM.gain)
  audio.camOsc.start()
  audio.clatterGain = ctx.createGain()
  audio.clatterGain.gain.value = 0
  audio.clatter
    .connect(audio.clatterBP)
    .connect(audio.clatterAM)
    .connect(audio.clatterGain)
    .connect(audio.busEngine)

  const intake = noiseBand(audio, 0.63, audio.busIntake, 1600, 1.1)
  audio.intakeBP = intake.filter
  audio.intakeGain = intake.gain

  // Warm, low-passed V6 idle bed that crossfades out as RPM or throttle rises.
  audio.idleSrc = ctx.createBufferSource()
  audio.idleSrc.buffer = makeIdleLoopBuffer(ctx)
  audio.idleSrc.loop = true
  audio.idleLP = ctx.createBiquadFilter()
  audio.idleLP.type = 'lowpass'
  audio.idleLP.frequency.value = 780
  audio.idleLP.Q.value = 0.65
  audio.idleGain = ctx.createGain()
  audio.idleGain.gain.value = 0
  audio.idleSrc
    .connect(audio.idleLP)
    .connect(audio.idleGain)
    .connect(audio.busEngine)
  audio.idleSrc.start()

  audio.idleSub = ctx.createOscillator()
  audio.idleSub.type = 'triangle'
  audio.idleSub.frequency.value = 105
  audio.idleSubLP = ctx.createBiquadFilter()
  audio.idleSubLP.type = 'lowpass'
  audio.idleSubLP.frequency.value = 210
  audio.idleSubLP.Q.value = 0.7
  audio.idleSubGain = ctx.createGain()
  audio.idleSubGain.gain.value = 0
  audio.idleSub
    .connect(audio.idleSubLP)
    .connect(audio.idleSubGain)
    .connect(audio.busEngine)
  audio.idleSub.start()
}

export function buildTurbo(audio: EngineAudio): void {
  const ctx = audio.ctx!

  const turbo1 = makeOscillatorPair(ctx, {
    frequency: 1200,
    destination: audio.busTurbo,
  })
  audio.turbo1 = turbo1.osc
  audio.turboGain = turbo1.gain
  const turbo2 = makeOscillatorPair(ctx, {
    frequency: 2420,
    destination: audio.busTurbo,
  })
  audio.turbo2 = turbo2.osc
  audio.turbo2Gain = turbo2.gain
  const mguh = makeOscillatorPair(ctx, {
    frequency: 6000,
    destination: audio.busTurbo,
  })
  audio.mguh = mguh.osc
  audio.mguhGain = mguh.gain

  // MGU-K deploys only while the battery pushes.
  audio.mguk = ctx.createOscillator()
  audio.mguk.type = 'sawtooth'
  audio.mguk.frequency.value = 2000
  audio.mgukBP = ctx.createBiquadFilter()
  audio.mgukBP.type = 'bandpass'
  audio.mgukBP.frequency.value = 2000
  audio.mgukBP.Q.value = 6
  audio.mgukGain = ctx.createGain()
  audio.mgukGain.gain.value = 0
  audio.mguk
    .connect(audio.mgukBP)
    .connect(audio.mgukGain)
    .connect(audio.busTurbo)
  audio.mguk.start()

  const rush = noiseBand(audio, 0.29, audio.busTurbo, 3200, 8)
  audio.rushBP = rush.filter
  audio.rushGain = rush.gain
}

export function buildGearbox(audio: EngineAudio): void {
  const ctx = audio.ctx!
  audio.gearFinal = makeOscillatorPair(ctx, {
    type: 'triangle',
    frequency: 1200,
    destination: audio.busGearbox,
  }) // final drive, tracks road speed
  audio.gearCluster = makeOscillatorPair(ctx, {
    type: 'triangle',
    frequency: 3000,
    destination: audio.busGearbox,
  }) // gear cluster, tracks engine speed
}

export function buildTyres(audio: EngineAudio): void {
  const ctx = audio.ctx!

  const scrub = noiseBand(audio, 0.37, audio.busTyre, 1300, 1.1)
  audio.scrubBP = scrub.filter
  audio.scrubGain = scrub.gain

  audio.squeal = noiseSource(audio, 0.71)
  audio.squealBP = ctx.createBiquadFilter()
  audio.squealBP.type = 'bandpass'
  audio.squealBP.frequency.value = 1000
  audio.squealBP.Q.value = 16
  audio.squealGain = ctx.createGain()
  audio.squealGain.gain.value = 0
  audio.squealAM = ctx.createGain()
  audio.squealAM.gain.value = 1
  audio.stickSlip = ctx.createOscillator()
  audio.stickSlip.type = 'sawtooth'
  audio.stickSlip.frequency.value = 38
  audio.stickSlipDepth = ctx.createGain()
  audio.stickSlipDepth.gain.value = 0.5
  audio.stickSlip.connect(audio.stickSlipDepth).connect(audio.squealAM.gain)
  audio.stickSlip.start()
  audio.squeal
    .connect(audio.squealBP)
    .connect(audio.squealAM)
    .connect(audio.squealGain)
    .connect(audio.busTyre)

  const lock = noiseBand(audio, 0.17, audio.busTyre, 1650, 1.6)
  audio.lockBP = lock.filter
  audio.lockGain = lock.gain

  const brake = noiseBand(audio, 0.83, audio.busTyre, 2700, 22)
  audio.brakeBP = brake.filter
  audio.brakeGain = brake.gain
}

export function buildSurfaces(audio: EngineAudio): void {
  const ctx = audio.ctx!

  audio.ribOsc = ctx.createOscillator()
  audio.ribOsc.setPeriodicWave(audio.waves.rib)
  audio.ribOsc.frequency.value = 40
  audio.ribDepth = ctx.createGain()
  audio.ribDepth.gain.value = 0.9
  audio.ribOsc.connect(audio.ribDepth)
  audio.ribOsc.start()

  audio.kerbNoise = noiseSource(audio, 0.47)
  audio.kerbLP = ctx.createBiquadFilter()
  audio.kerbLP.type = 'lowpass'
  audio.kerbLP.frequency.value = 900
  audio.kerbLP.Q.value = 0.9
  audio.kerbAM = ctx.createGain()
  audio.kerbAM.gain.value = 0.4
  audio.ribDepth.connect(audio.kerbAM.gain)
  audio.kerbGain = ctx.createGain()
  audio.kerbGain.gain.value = 0
  audio.kerbNoise
    .connect(audio.kerbLP)
    .connect(audio.kerbAM)
    .connect(audio.kerbGain)
    .connect(audio.busSurface)

  const rough = noiseBand(audio, 0.91, audio.busSurface, 1100, 0.6)
  audio.roughBP = rough.filter
  audio.roughGain = rough.gain
}

export function buildAero(audio: EngineAudio): void {
  const windLow = noiseBand(audio, 0.05, audio.busWind, 240, 0.5)
  audio.windLowBP = windLow.filter
  audio.windLowGain = windLow.gain

  const windHi = noiseBand(audio, 0.59, audio.busWind, 2200, 0.45)
  audio.windHiBP = windHi.filter
  audio.windHiGain = windHi.gain
}

export function buildSpace(audio: EngineAudio): void {
  const ctx = audio.ctx!
  audio.convA = ctx.createConvolver()
  audio.convB = ctx.createConvolver()
  audio.convA.normalize = false
  audio.convB.normalize = false
  audio.convA.buffer = makeImpulseResponse(ctx, {
    ...SPACES.open,
    seed: 'audio/ir/open',
  })
  audio.convB.buffer = makeImpulseResponse(ctx, {
    ...SPACES.stands,
    seed: 'audio/ir/stands',
  })
  audio._irCache = { open: audio.convA.buffer, stands: audio.convB.buffer }
  audio._convSlot = 'A'
  audio._spaceOf = { A: 'open', B: 'stands' }

  audio.wetA = ctx.createGain()
  audio.wetB = ctx.createGain()
  audio.wetA.gain.value = 1
  audio.wetB.gain.value = 0

  audio.reverbReturn = ctx.createGain()
  audio.reverbReturn.gain.value = 0.55

  audio.reverbSend
    .connect(audio.convA)
    .connect(audio.wetA)
    .connect(audio.reverbReturn)
  audio.reverbSend
    .connect(audio.convB)
    .connect(audio.wetB)
    .connect(audio.reverbReturn)
  audio.reverbReturn.connect(audio.airLP)
}
