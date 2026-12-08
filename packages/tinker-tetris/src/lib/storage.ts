import Phaser from 'phaser'
import LocalStore from 'licia/LocalStore'

const REGISTRY_STORAGE_KEY = 'storage'

const STORAGE_KEYS = {
  bestScore: 'bestScore',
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

  getSoundEnabled(): boolean {
    return this.store.get(STORAGE_KEYS.soundEnabled) ?? true
  }

  setSoundEnabled(enabled: boolean) {
    this.store.set(STORAGE_KEYS.soundEnabled, enabled)
  }
}

export function initStorage(game: Phaser.Game) {
  if (!game.registry.has(REGISTRY_STORAGE_KEY)) {
    game.registry.set(
      REGISTRY_STORAGE_KEY,
      new GameStorage(new LocalStore('tinker-tetris')),
    )
  }
}

export function getStorage(scene: Phaser.Scene): GameStorage {
  return scene.registry.get(REGISTRY_STORAGE_KEY)
}
