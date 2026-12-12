/**
 * Sound effects are generated clips under public/sound/ — Howler handles the
 * preload and the low latency playback an arcade game needs.
 */

import { Howl, Howler } from 'howler'
import isNum from 'licia/isNum'

const BASE = 'sound'

const SOUNDS = [
  'hit',
  'break',
  'bounce',
  'split',
  'powerup',
  'life',
  'levelup',
  'gameover',
] as const

export type SoundKey = (typeof SOUNDS)[number]

const pool = new Map<SoundKey, Howl>()

/**
 * The music sits well under the effects: each effect carries its own mix
 * level at the call site, so this only needs to stay clearly in the
 * background.
 */
const BGM_VOLUME = 0.12

let bgm: Howl | null = null
let bgmId: number | null = null

function ensure(key: SoundKey): Howl {
  let sound = pool.get(key)
  if (!sound) {
    sound = new Howl({
      src: [`${BASE}/${key}.mp3`],
      preload: true,
    })
    pool.set(key, sound)
  }
  return sound
}

function ensureBgm(): Howl {
  if (!bgm) {
    bgm = new Howl({
      src: [`${BASE}/bgm.mp3`],
      loop: true,
      preload: true,
      volume: BGM_VOLUME,
    })
  }
  return bgm
}

/** Browsers only let audio start after the user interacts with the page. */
function unlock(): void {
  if (Howler.ctx?.state === 'suspended') {
    void Howler.ctx.resume()
  }
}

/**
 * A hidden tab suspends the audio context, and the next sound would then wait
 * for the resume to land. Waking the context as soon as the tab is visible
 * again keeps that first sound on time.
 */
function bindVisibility(): void {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) unlock()
  })
}

/** Loads every clip up front so the first play has no delay. */
export function initAudio(): void {
  for (const key of SOUNDS) ensure(key)
  ensureBgm()
  bindVisibility()
}

export function setSoundEnabled(enabled: boolean): void {
  Howler.mute(!enabled)
}

/** The rate lets one clip stand in for several effects. */
export function playSound(key: SoundKey, volume = 1, rate = 1): void {
  unlock()
  const sound = ensure(key)
  const id = sound.play()
  if (isNum(id)) {
    sound.volume(volume, id)
    sound.rate(rate, id)
  }
}

/** Starts the looping background track, or picks it back up after a pause. */
export function startBgm(): void {
  unlock()
  const sound = ensureBgm()
  if (bgmId !== null) {
    if (sound.playing(bgmId)) return
    // A paused track picks up where it stopped instead of starting over.
    const resumed = sound.play(bgmId)
    if (isNum(resumed)) {
      bgmId = resumed
      return
    }
    bgmId = null
  }
  const id = sound.play()
  if (isNum(id)) bgmId = id
}

/** Holds the track while an overlay is up. */
export function pauseBgm(): void {
  if (bgm && bgmId !== null) bgm.pause(bgmId)
}

/** Stops the track and rewinds it to the beginning. */
export function stopBgm(): void {
  if (!bgm) return
  bgm.stop()
  bgmId = null
}
