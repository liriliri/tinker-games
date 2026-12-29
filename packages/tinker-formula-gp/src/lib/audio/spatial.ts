import { clamp } from 'tinker-share/lib/math'
import { type VehicleLike } from './types'
import { segmentHitsBox } from 'tinker-share/lib/audio/occlusion'
import { CarVoice } from './carVoice'
import type { EngineAudio } from './index'
import { rampTo } from './ramp'

const SPEED_OF_SOUND = 343

export function updateListener(
  audio: EngineAudio,
  dt: number,
  t: number,
): void {
  const cam = audio.world?.camera
  const L = audio.ctx!.listener
  if (!cam || !L) return
  const e = cam.matrixWorld.elements
  const x = e[12]
  const y = e[13]
  const z = e[14]
  if (audio._hasListener && dt > 1e-5) {
    audio._lvx = (x - audio._lx) / dt
    audio._lvy = (y - audio._ly) / dt
    audio._lvz = (z - audio._lz) / dt
  }
  audio._lx = x
  audio._ly = y
  audio._lz = z
  audio._hasListener = true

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

export function updateOpponents(
  audio: EngineAudio,
  dt: number,
  t: number,
): void {
  const cars = audio.world?.field?.cars
  const voices = audio.voices
  if (!cars || !voices?.length || !audio._hasListener) return

  const order = audio._order
  let n = 0
  for (const c of cars) {
    if (c.vehicle === audio.vehicle) continue
    const p = c.vehicle.position
    const dx = p.x - audio._lx
    const dy = p.y - audio._ly
    const dz = p.z - audio._lz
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
    updateVoice(audio, voice, pick.c.vehicle, Math.sqrt(pick.d2), dt, t)
  }
}

export function updateVoice(
  audio: EngineAudio,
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
  const nx = (p.x - audio._lx) * inv
  const ny = (p.y - audio._ly) * inv
  const nz = (p.z - audio._lz) * inv
  const vSrc = vx * nx + vy * ny + vz * nz // +ve = receding
  const vLis = audio._lvx * nx + audio._lvy * ny + audio._lvz * nz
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
  set(voice.turboGain.gain, rpmN * load * 0.03, 0.07)

  set(voice.exhaustBP.frequency, (260 + rpmN * 620) * doppler, 0.06)
  set(voice.exhaustGain.gain, (0.05 + rpmN * 0.1) * (0.4 + load * 0.6), 0.06)

  const sa = v.slipAngle ?? [0, 0, 0, 0]
  const scrub = clamp(
    (Math.max(Math.abs(sa[0]), Math.abs(sa[2])) - 0.056) / 0.16,
    0,
    1,
  )
  set(voice.tyreBP.frequency, (900 + scrub * 1100) * doppler, 0.06)
  set(voice.tyreGain.gain, scrub * 0.1 * clamp((v.speed ?? 0) / 14, 0, 1), 0.05)

  let occluded = false
  for (const b of audio._occBoxes) {
    if (
      segmentHitsBox(audio._lx, audio._ly, audio._lz, p.x, p.y + 0.5, p.z, b)
    ) {
      occluded = true
      break
    }
  }
  const air = 20000 * Math.exp(-dist / 140) + 1200
  set(
    voice.lp.frequency,
    Math.min(air, occluded ? 780 : 8500),
    occluded ? 0.06 : 0.12,
  )
  set(voice.gain.gain, occluded ? 0.4 : 1.0, 0.08)
  set(voice.send.gain, clamp(0.12 + dist / 220, 0.12, 0.6), 0.15)
}

export function updateSpace(audio: EngineAudio): void {
  if (!audio.world || audio._t - (audio._spaceCheck ?? -9) < 0.25) return
  audio._spaceCheck = audio._t

  const env = audio.world.environment
  const v = audio.vehicle
  if (env && v && env.pitFrom !== undefined && env.pitTo !== undefined) {
    const s = v.trackS ?? 0
    const inS =
      env.pitFrom < env.pitTo
        ? s >= env.pitFrom && s <= env.pitTo
        : s >= env.pitFrom || s <= env.pitTo
    const hw = audio.world.circuit?.halfWidth ?? 6.7
    if (inS && (v.trackLateral ?? 0) < -(hw + 2)) {
      audio.setSpace('pit', 1)
      return
    }
  }

  // Otherwise nearby grandstand walls within ~34 m imply early reflections.
  let near = Infinity
  for (const b of audio._occBoxes) {
    const dx = Math.max(b.x0 - audio._lx, 0, audio._lx - b.x1)
    const dz = Math.max(b.z0 - audio._lz, 0, audio._lz - b.z1)
    const d = Math.hypot(dx, dz)
    if (d < near) near = d
  }
  const enclosed = clamp(1 - near / 34, 0, 1)
  audio.setSpace(enclosed > 0.55 ? 'stands' : 'open', 0.35 + enclosed * 0.9)
}
