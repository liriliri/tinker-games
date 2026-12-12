import { Howl, Howler } from 'howler'
import { getMusicVolume } from '../lib/storage'

const MUSIC_GAIN = 0.7

let howl: Howl | null = null
let soundId: number | undefined

function ensure(): Howl {
  if (!howl) {
    howl = new Howl({
      src: ['sound/bgm.mp3'],
      loop: true,
      volume: getMusicVolume() * MUSIC_GAIN,
      preload: true,
    })
  }
  return howl
}

export function startMusic(): void {
  const sound = ensure()
  if (Howler.ctx?.state === 'suspended') void Howler.ctx.resume()
  if (soundId !== undefined && sound.playing(soundId)) return
  sound.stop()
  sound.volume(getMusicVolume() * MUSIC_GAIN)
  soundId = sound.play()
}

export function stopMusic(fadeSec = 1): void {
  if (!howl || soundId === undefined) return
  const id = soundId
  soundId = undefined
  if (fadeSec <= 0) {
    howl.stop(id)
    return
  }
  howl.fade(howl.volume(), 0, fadeSec * 1000, id)
  howl.once(
    'fade',
    () => {
      howl?.stop(id)
    },
    id,
  )
}

export function setMusicVolume(volume: number): void {
  if (howl && soundId !== undefined) howl.volume(volume * MUSIC_GAIN, soundId)
}
