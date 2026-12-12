import sortBy from 'licia/sortBy'
import type { Enemy } from './Enemy'

/** Live enemies indexed by the first letter still to be typed. */
export class TargetRegistry {
  private readonly targets = new Map<string, Enemy[]>()

  register(enemy: Enemy): void {
    const letter = enemy.nextLetter
    const list = this.targets.get(letter)
    if (list) list.push(enemy)
    else this.targets.set(letter, [enemy])
  }

  unregister(enemy: Enemy): void {
    const list = this.targets.get(enemy.nextLetter)
    if (!list) return
    const index = list.indexOf(enemy)
    if (index >= 0) list.splice(index, 1)
    if (!list.length) this.targets.delete(enemy.nextLetter)
  }

  clear(): void {
    this.targets.clear()
  }

  isTaken(letter: string): boolean {
    return this.targets.has(letter)
  }

  /**
   * Picks the enemy a typed letter locks onto. When several start with the
   * same letter, the letters already buffered narrow them down, and the
   * nearest one wins.
   */
  pick(
    letter: string,
    buffered: readonly string[],
    distanceTo: (enemy: Enemy) => number,
  ): Enemy | null {
    const registered = this.targets.get(letter)
    if (!registered || !registered.length) return null

    let candidates: Enemy[] = registered
    if (candidates.length > 1) {
      for (let i = 0; i < buffered.length; i++) {
        const narrowed = candidates.filter(
          (enemy) => enemy.remainingWord.charAt(i + 1) === buffered[i],
        )
        if (!narrowed.length) break
        candidates = narrowed
        if (candidates.length === 1) break
      }
    }

    return sortBy(candidates, (enemy) => distanceTo(enemy))[0]
  }
}
