import { VERSUS_LINES_PER_LEVEL, VERSUS_MAX_LEVEL } from './constants'
import { Player, type ClearEvent } from './player'
import { createRng } from './rng'

interface VersusEvents {
  onAttack?: (attacker: Player, defender: Player, rows: number) => void
  onRoundWin?: (winner: Player, loser: Player) => void
  onMatchWin?: (winner: Player) => void
  onGarbage?: (player: Player, rows: number) => void
  onLevelUp?: (level: number) => void
}

const ROUNDS_TO_WIN = 2

/**
 * Local two-player battle on one keyboard. Both players draw from the same
 * piece sequence so a match is decided by skill, not by luck of the bag, and
 * they share one level that rises as the two of them clear lines together.
 */
export class VersusMatch {
  readonly players: [Player, Player]
  readonly events: VersusEvents = {}

  round = 1
  wins: [number, number] = [0, 0]
  finished = false
  winner: Player | null = null
  level = 1

  private readonly seed: number
  private totalLines = 0

  constructor(seed: number) {
    // Identical seeds give both sides the same 7-bag sequence.
    this.seed = seed >>> 0
    this.players = [
      new Player(this.playerOptions()),
      new Player(this.playerOptions()),
    ]
    this.bind(0)
    this.bind(1)
  }

  private playerOptions() {
    return {
      seed: this.seed,
      linesPerLevel: VERSUS_LINES_PER_LEVEL,
      maxLevel: VERSUS_MAX_LEVEL,
      sharedLevel: true,
      garbageRng: this.garbageRng(),
    }
  }

  private garbageRng(): () => number {
    return createRng((this.seed ^ 0x9e3779b9) + this.round * 7919)
  }

  /** Clears the boards for a new round but keeps the score of the match. */
  resetRound(): void {
    this.round += 1
    this.totalLines = 0
    this.level = 1
    const garbageRng = this.garbageRng()
    for (const player of this.players) {
      player.setGarbageRng(garbageRng)
      player.reset()
    }
  }

  /** Starts the match over from scratch, wins included. */
  resetMatch(): void {
    this.wins = [0, 0]
    this.finished = false
    this.winner = null
    this.round = 0
    this.resetRound()
  }

  private bind(index: number): void {
    const player = this.players[index]
    const opponent = this.players[1 - index]
    player.events.onClear = (_p, event: ClearEvent) => {
      if (event.attack > 0) {
        opponent.receiveGarbage(event.attack)
        this.events.onAttack?.(player, opponent, event.attack)
      }
    }
    player.events.onGarbage = (_p, rows) => {
      this.events.onGarbage?.(player, rows)
    }
    player.events.onLost = () => {
      this.finishRound(index)
    }
  }

  private finishRound(loserIndex: number): void {
    if (this.finished) return
    const winner = this.players[1 - loserIndex]
    const loser = this.players[loserIndex]
    this.wins[1 - loserIndex]++
    this.events.onRoundWin?.(winner, loser)
    if (this.wins[1 - loserIndex] >= ROUNDS_TO_WIN) {
      this.finished = true
      this.winner = winner
      this.events.onMatchWin?.(winner)
    }
  }

  /** Level shared by both players, driven by the lines they clear together. */
  private updateLevel(): void {
    const next = Math.min(
      VERSUS_MAX_LEVEL,
      1 + Math.floor(this.totalLines / VERSUS_LINES_PER_LEVEL),
    )
    if (next <= this.level) return
    this.level = next
    for (const player of this.players) {
      player.setLevel(next)
    }
    this.events.onLevelUp?.(next)
  }

  update(dt: number): void {
    if (this.finished) return
    for (const player of this.players) {
      const before = player.lines
      player.update(dt)
      if (player.lines !== before) {
        this.totalLines += player.lines - before
        this.updateLevel()
      }
    }
  }
}
