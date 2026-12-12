import type { Enemy, EnemyKind } from './Enemy'
import type { Player } from './Player'
import type { SfxName } from './sfx'

/** The slice of the game scene that entities are allowed to talk to. */
export interface World {
  readonly player: Player
  readonly speedFactor: number
  isLetterTaken(letter: string): boolean
  registerTarget(enemy: Enemy): void
  unregisterTarget(enemy: Enemy): void
  setCurrentTarget(enemy: Enemy | null): void
  spawnEnemy(kind: EnemyKind, x: number, y: number, angle: number): Enemy
  removeEnemy(enemy: Enemy, silent: boolean): void
  spawnPlasma(x: number, y: number, target: Enemy): void
  spawnBurst(
    x: number,
    y: number,
    puffs: number,
    sparks: number,
    spread?: number,
  ): void
  spawnBlast(x: number, y: number): void
  flashBackdrop(seconds: number): void
  shake(strength: number): void
  play(name: SfxName): void
  destroyPlayer(): void
}
