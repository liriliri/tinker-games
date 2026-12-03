import { Howl, Howler } from 'howler'

type SoundName =
  | 'bullet_shot'
  | 'bullet_hit_1'
  | 'bullet_hit_2'
  | 'explosion_1'
  | 'explosion_2'
  | 'game_over'
  | 'pause'
  | 'powerup_appear'
  | 'powerup_pick'
  | 'stage_start'
  | 'statistics'
  | 'tank_move'

const SOUND_FILES: Record<SoundName, string> = {
  bullet_shot: 'sound/bullet_shot.mp3',
  bullet_hit_1: 'sound/bullet_hit_1.mp3',
  bullet_hit_2: 'sound/bullet_hit_2.mp3',
  explosion_1: 'sound/explosion_1.mp3',
  explosion_2: 'sound/explosion_2.mp3',
  game_over: 'sound/game_over.mp3',
  pause: 'sound/pause.mp3',
  powerup_appear: 'sound/powerup_appear.mp3',
  powerup_pick: 'sound/powerup_pick.mp3',
  stage_start: 'sound/stage_start.mp3',
  statistics: 'sound/statistics.mp3',
  tank_move: 'sound/tank_move.mp3',
}

/**
 * The drive loop ramps in and out rather than cutting, so starting or
 * stopping the rumble never clicks.
 */
const LOOP_FADE_IN_MS = 160
const LOOP_FADE_OUT_MS = 260

/**
 * Thin wrapper around Howler that lazily unlocks the audio context on the
 * first user gesture, as browsers require.
 */
export class AudioManager {
  private readonly sounds = new Map<SoundName, Howl>()
  /** Volume each loop is heading towards; `0` means it is fading out. */
  private readonly loopTargets = new Map<SoundName, number>()
  private unlocked = false
  constructor() {
    for (const [name, file] of Object.entries(SOUND_FILES) as [
      SoundName,
      string,
    ][]) {
      this.sounds.set(
        name,
        new Howl({
          src: [file],
          preload: true,
          volume: this.volumeFor(name),
          loop: name === 'tank_move',
        }),
      )
    }

    const unlock = () => this.unlock()
    window.addEventListener('keydown', unlock, { once: true })
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('gamepadconnected', unlock, { once: true })
  }

  private volumeFor(name: SoundName) {
    switch (name) {
      case 'bullet_shot':
        return 0.32
      case 'bullet_hit_1':
      case 'bullet_hit_2':
        return 0.45
      case 'explosion_1':
        return 0.5
      case 'explosion_2':
        return 0.5
      case 'stage_start':
        return 0.55
      case 'game_over':
        return 0.6
      case 'tank_move':
        return 0.28
      default:
        return 0.5
    }
  }

  private unlock() {
    if (this.unlocked) return
    if (Howler.ctx?.state === 'suspended') {
      void Howler.ctx.resume()
    }
    this.unlocked = true
  }

  play(name: SoundName, volume = 1) {
    const sound = this.sounds.get(name)
    if (!sound) return
    sound.volume(volume * this.volumeFor(name))
    sound.play()
  }

  /**
   * Ramp the loop to `volumeScale` of the cue's base volume. The cue starts
   * silent and fades up, and a running loop is never restarted, so it never
   * jumps back to the top of the sample mid-drive.
   */
  playLoop(name: SoundName, volumeScale = 1) {
    const sound = this.sounds.get(name)
    if (!sound) return

    const target = this.volumeFor(name) * volumeScale

    // Howler decides when a loop is alive: a rejected play or an interrupted
    // context stops it behind our back, and it has to be started again even
    // when the target volume did not change.
    if (!sound.playing()) {
      this.loopTargets.set(name, target)
      sound.volume(0)
      sound.play()
      sound.fade(0, target, LOOP_FADE_IN_MS)
      return
    }

    // Re-fading every frame would restart the ramp each time.
    if (this.loopTargets.get(name) === target) return
    this.loopTargets.set(name, target)
    sound.fade(sound.volume(), target, LOOP_FADE_IN_MS)
  }

  /**
   * Ramp the loop down to silence but keep it running, so a moving tank can
   * pick the rumble back up without restarting the sample.
   */
  stopLoop(name: SoundName) {
    const sound = this.sounds.get(name)
    if (!sound) return

    if (this.loopTargets.get(name) === 0) return
    this.loopTargets.set(name, 0)
    if (!sound.playing()) return

    sound.fade(sound.volume(), 0, LOOP_FADE_OUT_MS)
  }

  /** Fade the loop out and shut it down once the ramp has finished. */
  stop(name: SoundName) {
    const sound = this.sounds.get(name)
    if (!sound) return

    if (!this.loopTargets.has(name) || !sound.playing()) {
      sound.stop()
      return
    }

    this.loopTargets.set(name, 0)
    sound.fade(sound.volume(), 0, LOOP_FADE_OUT_MS)
    setTimeout(() => {
      // A ramp back up in the meantime cancels the shutdown.
      if (this.loopTargets.get(name) !== 0) return
      sound.stop()
    }, LOOP_FADE_OUT_MS)
  }
}
