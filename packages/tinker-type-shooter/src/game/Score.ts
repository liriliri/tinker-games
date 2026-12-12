import find from 'licia/find'

/** Streak length at which the score multiplier steps up. */
const MULTIPLIER_TIERS: Array<readonly [number, number]> = [
  [20, 2],
  [50, 3],
]

export class Score {
  score = 0
  streak = 0
  longestStreak = 0
  hits = 0
  misses = 0
  kills = 0
  multiplier = 1

  reset(): void {
    this.score = 0
    this.streak = 0
    this.longestStreak = 0
    this.hits = 0
    this.misses = 0
    this.kills = 0
    this.multiplier = 1
  }

  /** Records a correct letter; returns the new multiplier when a tier is reached. */
  hit(): number | null {
    this.score += this.multiplier
    this.hits++
    this.streak++
    this.longestStreak = Math.max(this.longestStreak, this.streak)
    const tier = find(MULTIPLIER_TIERS, ([streak]) => streak === this.streak)
    if (!tier) return null
    this.multiplier = tier[1]
    return tier[1]
  }

  miss(): void {
    this.multiplier = 1
    this.streak = 0
    this.misses++
  }

  get accuracy(): number {
    return this.hits ? (this.hits / (this.hits + this.misses)) * 100 : 0
  }
}
