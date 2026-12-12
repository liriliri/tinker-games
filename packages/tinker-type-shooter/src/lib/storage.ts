import LocalStore from 'licia/LocalStore'

const store = new LocalStore('tinker-type-shooter')

const DEFAULT_VOLUME = 0.5

export function getBestScore(): number {
  return (store.get('bestScore') as number | undefined) ?? 0
}

export function setBestScore(score: number): void {
  store.set('bestScore', score)
}

export function getSoundVolume(): number {
  return (store.get('soundVolume') as number | undefined) ?? DEFAULT_VOLUME
}

export function setSoundVolume(volume: number): void {
  store.set('soundVolume', volume)
}

export function getMusicVolume(): number {
  return (store.get('musicVolume') as number | undefined) ?? DEFAULT_VOLUME
}

export function setMusicVolume(volume: number): void {
  store.set('musicVolume', volume)
}
