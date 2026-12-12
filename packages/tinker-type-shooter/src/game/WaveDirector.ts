import clamp from 'licia/clamp'
import shuffle from 'licia/shuffle'
import type { EnemyKind } from './Enemy'

interface WaveType {
  kind: EnemyKind
  count: number
  incEvery: number
}

const SPAWN_WAIT_DECAY = 0.97
const MIN_SPAWN_WAIT = 0.2
const MAX_SPAWN_WAIT = 1
const SPEED_INCREASE = 1.05
const INITIAL_SPAWN_WAIT = 0.7
const INITIAL_TYPES: readonly WaveType[] = [
  { kind: 'oppressor', count: 0, incEvery: 7 },
  { kind: 'destroyer', count: 0, incEvery: 3 },
  { kind: 'mine', count: 3, incEvery: 1 },
]

/** Builds each wave's spawn queue and the speed-up that comes with it. */
export class WaveDirector {
  wave = 0
  speedFactor = 1
  spawnWait = INITIAL_SPAWN_WAIT
  currentSpawnWait = INITIAL_SPAWN_WAIT
  private queue: EnemyKind[] = []
  private types: WaveType[] = INITIAL_TYPES.map((type) => ({ ...type }))

  get remaining(): number {
    return this.queue.length
  }

  reset(): void {
    this.wave = 0
    this.speedFactor = 1
    this.spawnWait = INITIAL_SPAWN_WAIT
    this.currentSpawnWait = INITIAL_SPAWN_WAIT
    this.queue = []
    this.types = INITIAL_TYPES.map((type) => ({ ...type }))
  }

  nextWave(): void {
    this.wave++
    this.spawnWait = clamp(
      this.spawnWait * SPAWN_WAIT_DECAY,
      MIN_SPAWN_WAIT,
      MAX_SPAWN_WAIT,
    )
    this.currentSpawnWait = this.spawnWait
    this.speedFactor *= SPEED_INCREASE

    // A capital ship joining the wave takes a slot from the types after it,
    // so the total grows slowly instead of jumping on every unlock.
    let taken = 0
    const queue: EnemyKind[] = []
    for (const type of this.types) {
      type.count -= taken
      if (this.wave % type.incEvery === 0) {
        type.count++
        taken++
      }
      for (let i = 0; i < type.count; i++) queue.push(type.kind)
    }
    this.queue = shuffle(queue)
  }

  take(): EnemyKind | undefined {
    return this.queue.pop()
  }
}
