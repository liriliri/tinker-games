import Phaser from 'phaser'
import LocalStore from 'licia/LocalStore'

const REGISTRY_STORAGE_KEY = 'storage'
const STORE_NAME = 'tinker-tetris'

/** The sound toggle is gone, so stale saves must not keep the old flag. */
const LEGACY_SOUND_KEY = 'soundEnabled'

const STORAGE_KEYS = {
  bestScore: 'bestScore',
} as const

class GameStorage {
  constructor(private store: LocalStore) {}

  getBestScore(): number {
    return this.store.get(STORAGE_KEYS.bestScore) ?? 0
  }

  setBestScore(score: number) {
    if (score > this.getBestScore()) {
      this.store.set(STORAGE_KEYS.bestScore, score)
    }
  }
}

export function initStorage(game: Phaser.Game) {
  if (game.registry.has(REGISTRY_STORAGE_KEY)) return
  const store = new LocalStore(STORE_NAME)
  store.remove(LEGACY_SOUND_KEY)
  game.registry.set(REGISTRY_STORAGE_KEY, new GameStorage(store))
}

export function getStorage(scene: Phaser.Scene): GameStorage {
  return scene.registry.get(REGISTRY_STORAGE_KEY)
}
