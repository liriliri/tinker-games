import Phaser from 'phaser'
import LocalStore from 'licia/LocalStore'

const REGISTRY_STORAGE_KEY = 'storage'
const STORE_NAME = 'tinker-block-breaker'

const STORAGE_KEYS = {
  bestScore: 'bestScore',
  unlockedStage: 'unlockedStage',
  soundEnabled: 'soundEnabled',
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

  /** The first stage of the furthest block of ten that has been reached. */
  getUnlockedStage(): number {
    return this.store.get(STORAGE_KEYS.unlockedStage) ?? 1
  }

  setUnlockedStage(stage: number) {
    if (stage > this.getUnlockedStage()) {
      this.store.set(STORAGE_KEYS.unlockedStage, stage)
    }
  }

  getSoundEnabled(): boolean {
    return this.store.get(STORAGE_KEYS.soundEnabled) ?? true
  }

  setSoundEnabled(enabled: boolean) {
    this.store.set(STORAGE_KEYS.soundEnabled, enabled)
  }
}

export function initStorage(game: Phaser.Game) {
  if (game.registry.has(REGISTRY_STORAGE_KEY)) return
  const store = new LocalStore(STORE_NAME)
  game.registry.set(REGISTRY_STORAGE_KEY, new GameStorage(store))
}

export function getStorage(scene: Phaser.Scene): GameStorage {
  return scene.registry.get(REGISTRY_STORAGE_KEY)
}
