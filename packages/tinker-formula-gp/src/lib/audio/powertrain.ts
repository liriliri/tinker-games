import { clamp, lerp, smoothstep } from 'tinker-share/lib/math'
import { IDLE_REF_RPM } from './dsp'
import type { EngineAudio } from './index'
import { rampTo } from './ramp'
import { burst, thump } from './effects'

export function updateEngine(audio: EngineAudio, dt: number, t: number): void {
  const v = audio.vehicle!
  const cfg = v.cfg ?? { redline: 15000 }
  const rpm = v.rpm ?? 0
  const rpmN = clamp(rpm / cfg.redline, 0, 1.08)
  const load = clamp(v.controls?.throttle ?? 0, 0, 1)
  const decel = clamp(-(v.gLong ?? 0), 0, 3)

  // A 720 deg cycle spans two crank revolutions, so frequency is rpm / 120.
  const cycle = clamp(rpm / 120, 12, 160)
  const set = rampTo(t)
  set(audio.oscLow.osc.frequency, cycle, 0.012)
  set(audio.oscMid.osc.frequency, cycle, 0.012)
  set(audio.oscHigh.osc.frequency, cycle, 0.012)
  set(audio.halfOrder.frequency, cycle * 3, 0.02) // 1.5 order = fire/2
  set(audio.jitter.gain, cycle * 0.004, 0.08) // +-0.4% of crank speed
  set(audio.camOsc.frequency, cycle, 0.02) // camshaft = cycle rate

  const wLow = 1 - smoothstep(0.2, 0.58, rpmN)
  const wHigh = smoothstep(0.42, 0.94, rpmN) * 0.72
  const wMid = clamp(1 - wLow - wHigh, 0, 1) + 0.18
  const norm = 1 / (wLow + wMid + wHigh)
  set(audio.oscLow.gain.gain, wLow * norm, 0.06)
  set(audio.oscMid.gain.gain, wMid * norm, 0.06)
  set(audio.oscHigh.gain.gain, wHigh * norm, 0.06)

  const overrun =
    (1 - load) * smoothstep(0.22, 0.5, rpmN) * clamp(0.35 + decel * 0.5, 0, 1)
  // Half-order harmonic stays present on throttle but comes forward only off-throttle.
  set(audio.halfGain.gain, (0.028 + overrun * 0.075) * (0.5 + rpmN * 0.5), 0.06)

  set(audio.drive.gain, 0.55 + load * 2.1 + rpmN * 1.15, 0.05)

  // Blend smoothly between the warm idle bed and the full synth engine voice.
  const idleRpmFade = 1 - smoothstep(0.28, 0.46, rpmN)
  const idleLoadFade = 1 - smoothstep(0.05, 0.42, load)
  const idleBlend = idleRpmFade * idleLoadFade

  // Two-rate organic idle undulation (slow breathing + gentle combustion lope)
  // so the parked idle feels alive rather than a static drone.
  const breath =
    0.6 * Math.sin(audio._t * 0.85 * Math.PI * 2) +
    0.4 * Math.sin(audio._t * 1.37 * Math.PI * 2 + 1.1)
  const lope = Math.sin(audio._t * 4.1 * Math.PI * 2 + breath * 0.5)
  const pitchDrift = 1 + idleBlend * (breath * 0.018 + lope * 0.008)
  const ampDrift = 1 + idleBlend * (breath * 0.16 + lope * 0.08)
  const lpDrift = idleBlend * (breath * 65 + lope * 30)

  set(
    audio.idleSrc.playbackRate,
    clamp((rpm / IDLE_REF_RPM) * pitchDrift, 0.5, 2.0),
    0.03,
  )
  set(
    audio.idleLP.frequency,
    Math.max(260, 480 + load * 420 + rpmN * 240 + lpDrift),
    0.06,
  )
  set(
    audio.idleGain.gain,
    idleBlend * 0.11 * (0.85 + 0.15 * load) * ampDrift,
    0.06,
  )
  set(audio.idleSub.frequency, cycle * 3 * pitchDrift, 0.03)
  set(audio.idleSubGain.gain, idleBlend * 0.045 * ampDrift, 0.06)

  const core =
    (0.085 + 0.48 * Math.pow(rpmN, 0.8)) *
    (0.34 + 0.66 * load) *
    (1 - idleBlend * 0.97)
  set(audio.engineGain.gain, core, 0.035)

  set(audio.resBody.frequency, 330 + rpmN * 300, 0.06)
  audio.resBody.gain.setTargetAtTime(5.0 + load * 5.5, t, 0.08)
  set(audio.resAirbox.frequency, 1150 + rpmN * 1700, 0.05)
  audio.resAirbox.Q.setTargetAtTime(0.95 + load * 0.85, t, 0.08)
  audio.resAirbox.gain.setTargetAtTime(0.75 + load * 3.0, t, 0.06)
  const rawTone = (2100 + rpmN * 5600) * (0.42 + load * 0.58)
  set(audio.tone.frequency, lerp(rawTone, 1100, idleBlend * 0.6), 0.045)

  set(
    audio.exhaustGain.gain,
    ((0.02 + rpmN * 0.045) * (0.45 + load * 0.55) + overrun * 0.055) *
      (1 - idleBlend * 0.7),
    0.05,
  )
  set(
    audio.exhaustBP.frequency,
    (240 + rpmN * 700) * (1 - overrun * 0.45),
    0.06,
  )
  set(
    audio.clatterGain.gain,
    (0.004 + rpmN * 0.014) * (0.55 + load * 0.45) * (1 - idleBlend * 0.95),
    0.06,
  )
  set(audio.clatterBP.frequency, 3200 + rpmN * 2600, 0.08)
  set(audio.intakeGain.gain, (0.012 + rpmN * 0.035) * load * load, 0.05)
  set(audio.intakeBP.frequency, 1200 + rpmN * 2400, 0.05)

  // --- rev limiter: audio-rate ignition cut ------------------------------
  const atLimit =
    clamp((rpm - cfg.redline * 0.982) / (cfg.redline * 0.022), 0, 1) * load
  set(audio.limiterOsc.frequency, 52 + atLimit * 14, 0.03)
  set(audio.limiterDepth.gain, atLimit * 0.92, 0.012)

  // --- turbo / MGU-H -----------------------------------------------------
  const boostTarget = load * (0.22 + 0.78 * smoothstep(0.15, 0.85, rpmN))
  const tau = boostTarget > audio._boost ? 0.28 : 0.55
  audio._boost = lerp(audio._boost, boostTarget, 1 - Math.exp(-dt / tau))
  const spool = clamp(audio._boost, 0, 1)
  const blade = 1050 + spool * 5300
  set(audio.turbo1.frequency, blade, 0.05)
  set(audio.turbo2.frequency, blade * 2.02, 0.05)
  set(audio.turboGain.gain, Math.pow(spool, 1.4) * 0.033, 0.06)
  set(audio.turbo2Gain.gain, Math.pow(spool, 1.8) * 0.011, 0.06)
  set(audio.mguh.frequency, 3600 + spool * 7200, 0.06)
  set(audio.mguhGain.gain, Math.pow(spool, 2.0) * 0.007, 0.07)
  set(audio.rushBP.frequency, blade, 0.05)
  set(audio.rushGain.gain, spool * 0.03, 0.06)

  // MGU-K deploy: 8 x crank order, present only while energy is going in.
  const deploying =
    (v.controls?.ers || load > 0.9) && (v.ers ?? 0) > 0 && rpm > 5000 ? 1 : 0
  audio._ersBlend = lerp(audio._ersBlend, deploying, 1 - Math.exp(-dt * 6))
  const mgukF = clamp((rpm / 60) * 8, 200, 12000)
  set(audio.mguk.frequency, mgukF, 0.04)
  set(audio.mgukBP.frequency, mgukF, 0.04)
  set(audio.mgukGain.gain, audio._ersBlend * 0.012 * (0.4 + rpmN * 0.6), 0.08)

  if (
    load < 0.12 &&
    audio._boost > 0.34 &&
    audio._t - (audio._lastGate ?? -9) > 0.35
  ) {
    audio._lastGate = audio._t
    burst(audio, {
      freq: 2900,
      Q: 7,
      gain: 0.2,
      decay: 0.26,
      am: 38 + audio._rng() * 26,
    })
    audio._boost *= 0.35
  }

  // --- overrun crackle ---------------------------------------------------
  audio._popTimer -= dt
  if (overrun > 0.25 && audio._popTimer <= 0) {
    const rate = 3 + overrun * 16
    audio._popTimer = (0.35 + audio._rng() * 0.9) / rate
    const hot = audio._rng()
    if (hot > 0.86) {
      burst(audio, {
        freq: 260 + audio._rng() * 180,
        Q: 0.9,
        gain: 0.26 * overrun,
        decay: 0.13,
      })
      thump(audio, { freq: 74, gain: 0.14 * overrun, decay: 0.08 })
    } else {
      burst(audio, {
        freq: 700 + audio._rng() * 1700,
        Q: 2.5 + audio._rng() * 5,
        gain: 0.1 * overrun,
        decay: 0.035 + audio._rng() * 0.04,
      })
    }
  }

  const drs = !!v.drsActive
  if (drs !== audio._lastDrs) {
    thump(audio, {
      freq: drs ? 150 : 110,
      gain: drs ? 0.16 : 0.24,
      decay: 0.06,
      type: 'square',
    })
    burst(audio, {
      freq: drs ? 1900 : 1300,
      Q: 1.6,
      gain: drs ? 0.09 : 0.14,
      decay: 0.05,
    })
    audio._lastDrs = drs
  }

  audio._load = load
}

export function updateDriveline(audio: EngineAudio, t: number): void {
  const v = audio.vehicle!
  const speed = v.speed ?? 0
  const set = rampTo(t)
  const wheelR = v.cfg?.wheelRadius ?? 0.36

  const wheelRps = speed / (2 * Math.PI * wheelR)
  const finalMesh = clamp(wheelRps * 38, 40, 9000)
  const clusterMesh = clamp(((v.rpm ?? 0) / 60) * 17, 60, 11000)
  set(audio.gearFinal.osc.frequency, finalMesh, 0.03)
  set(audio.gearCluster.osc.frequency, clusterMesh, 0.03)

  const drive = 0.62 + 0.38 * audio._load!
  const speedUp = clamp(speed / 24, 0, 1)
  set(audio.gearFinal.gain.gain, 0.014 * drive * speedUp, 0.06)
  set(audio.gearCluster.gain.gain, 0.008 * drive * speedUp, 0.06)
}
