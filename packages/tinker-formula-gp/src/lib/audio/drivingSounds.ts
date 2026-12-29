import { clamp } from 'tinker-share/lib/math'
import type { EngineAudio } from './index'
import { rampTo } from './ramp'

export function updateTyres(audio: EngineAudio, t: number): void {
  const v = audio.vehicle!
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

  set(audio.scrubGain.gain, scrub01 * 0.085 * moving, 0.05)
  set(audio.scrubBP.frequency, 1050 + scrub01 * 1200, 0.06)

  const squeal = Math.pow(scrub01, 1.6) * moving
  set(audio.squealGain.gain, squeal * 0.075, 0.05)
  set(
    audio.squealBP.frequency,
    780 + scrub01 * 1150 + (slipR > slipF ? 180 : 0),
    0.05,
  )
  audio.squealBP.Q.setTargetAtTime(9 + squeal * 16, t, 0.08)
  set(
    audio.stickSlip.frequency,
    24 + scrub01 * 62 + clamp(speed / 3, 0, 24),
    0.06,
  )
  set(audio.stickSlipDepth.gain, 0.25 + squeal * 0.45, 0.06)

  const lock01 = Math.max(lk[0], lk[1], lk[2], lk[3])
  set(audio.lockGain.gain, clamp(lock01 * 1.4, 0, 1) * 0.075 * moving, 0.04)
  set(audio.lockBP.frequency, 1450 + lock01 * 900, 0.05)

  const bt = v.brakeTemp ?? [300, 300, 300, 300]
  const hot = clamp((Math.max(bt[0], bt[1], bt[2], bt[3]) - 340) / 480, 0, 1)
  const brake = clamp(v.controls?.brake ?? 0, 0, 1)
  const shriek =
    brake *
    hot *
    (0.3 + 0.7 * clamp(1 - speed / 72, 0, 1)) *
    clamp(speed / 6, 0, 1)
  set(audio.brakeGain.gain, shriek * 0.045, 0.06)
  set(
    audio.brakeBP.frequency,
    2350 + clamp(1 - speed / 80, 0, 1) * 1000 + hot * 350,
    0.08,
  )
}

export function updateSurfaces(
  audio: EngineAudio,
  dt: number,
  t: number,
): void {
  const v = audio.vehicle!
  const set = rampTo(t)
  const speed = v.speed ?? 0
  const hw = audio.world?.circuit?.halfWidth ?? 6.7
  const lat = Math.abs(v.trackLateral ?? 0)
  const off = lat - hw

  const onKerb = off > -0.35 && off < 1.5 && speed > 3
  const ribF = clamp(speed / 0.24, 6, 240)
  set(audio.ribOsc.frequency, ribF, 0.02)
  set(audio.kerbGain.gain, onKerb ? clamp(speed / 12, 0, 1) * 0.16 : 0, 0.04)
  set(audio.kerbLP.frequency, 400 + clamp(speed / 60, 0, 1) * 1400, 0.06)
  if (onKerb && !audio._onKerb) audio.playKerb(clamp(speed / 45, 0.3, 1))
  audio._onKerb = onKerb

  const grass =
    clamp((off - 1.4) / 1.2, 0, 1) * (1 - clamp((off - 5.0) / 1.5, 0, 1))
  const gravel = clamp((off - 5.2) / 1.6, 0, 1)
  const rough = Math.max(grass * 0.55, gravel) * clamp(speed / 18, 0, 1)
  set(audio.roughGain.gain, rough * 0.13, 0.05)
  set(audio.roughBP.frequency, gravel > grass ? 1500 : 3000, 0.08)
  audio.roughBP.Q.setTargetAtTime(gravel > grass ? 0.5 : 1.1, t, 0.1)

  audio._grainTimer -= dt
  if (gravel > 0.2 && speed > 6 && audio._grainTimer <= 0) {
    audio._grainTimer = (0.6 + audio._rng()) / (4 + gravel * 22)
    audio.playGravel(
      gravel * clamp(speed / 30, 0.2, 1) * (0.4 + audio._rng() * 0.6),
    )
  }
}

export function updateAero(audio: EngineAudio, t: number): void {
  const v = audio.vehicle!
  const set = rampTo(t)
  const speed = v.speed ?? 0
  const q = clamp(speed / 92, 0, 1.15)
  const wind = q * q
  set(audio.windLowGain.gain, wind * 0.05, 0.08)
  set(audio.windLowBP.frequency, 170 + wind * 240, 0.1)
  set(audio.windHiGain.gain, wind * 0.042, 0.08)
  set(audio.windHiBP.frequency, 1500 + wind * 2100, 0.1)
}
