import clamp from 'licia/clamp'
import { VOLUME_STEP } from '../game/constants'
import { setMusicVolume } from '../game/music'
import { setSoundVolume } from '../game/sfx'
import { t } from 'tinker-share/lib/i18n'
import {
  getMusicVolume,
  getSoundVolume,
  setMusicVolume as storeMusicVolume,
  setSoundVolume as storeSoundVolume,
} from '../lib/storage'
import type { MenuItem } from './Menu'

function volumeRow(
  caption: () => string,
  get: () => number,
  apply: (volume: number) => void,
  store: (volume: number) => void,
): MenuItem {
  const adjust = (step: number) => {
    // Rounding keeps repeated steps from drifting into values like 0.3000001.
    const volume = clamp(Math.round((get() + step) * 10) / 10, 0, 1)
    apply(volume)
    store(volume)
  }
  return {
    caption,
    text: () => `${Math.round(get() * 100)}%`,
    left: () => adjust(-VOLUME_STEP),
    right: () => adjust(VOLUME_STEP),
  }
}

/** The sound and music volume rows shared by the title and pause menus. */
export function volumeItems(): MenuItem[] {
  return [
    volumeRow(
      () => t('sound'),
      getSoundVolume,
      setSoundVolume,
      storeSoundVolume,
    ),
    volumeRow(
      () => t('music'),
      getMusicVolume,
      setMusicVolume,
      storeMusicVolume,
    ),
  ]
}
