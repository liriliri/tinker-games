import { TANK_KILL_SCORE, TANK_LEVELS } from '../game/constants'
import type { StatisticsFrame, StatisticsLabels } from '../game/statisticsView'
import type { TankLevel } from '../game/types'

export interface StatisticsInput {
  stageLabel: string
  players: Array<{
    score: number
    kills: Record<TankLevel, number>
  }>
}

type Phase =
  | { kind: 'intro'; remaining: number }
  | { kind: 'level-gap'; remaining: number; levelIndex: number }
  | { kind: 'count'; remaining: number; levelIndex: number }
  | { kind: 'after-level'; remaining: number; levelIndex: number }
  | { kind: 'before-total'; remaining: number }
  | { kind: 'hold'; remaining: number }
  | { kind: 'done' }

const INTRO_MS = 500
const LEVEL_GAP_MS = 250
const COUNT_TICK_MS = 160
const AFTER_LEVEL_MS = 200
const BEFORE_TOTAL_MS = 200
const HOLD_MS = 1000

/**
 * Battle City stage-clear tally: reveal kill counts per tank type with ticks,
 * then TOTAL, then hold briefly before the next stage.
 */
export class StatisticsAnimator {
  private input: StatisticsInput | null = null
  /** Per player × tank-level; -1 until that row is revealed. */
  private shown: number[][] = []
  private showTotal = false
  private phase: Phase = { kind: 'done' }
  private tickPending = false

  start(input: StatisticsInput) {
    this.input = input
    this.showTotal = false
    this.tickPending = false
    this.shown = input.players.map(() => TANK_LEVELS.map(() => -1))
    this.phase = { kind: 'intro', remaining: INTRO_MS }
  }

  /** Advance animation; returns true once the hold finishes. */
  update(dt: number): boolean {
    if (!this.input || this.isDone()) return true

    let remaining = dt
    while (remaining > 0 && !this.isDone()) {
      remaining = this.step(remaining)
    }
    return this.isDone()
  }

  private isDone() {
    return this.phase.kind === 'done'
  }

  /** True when a tally tick just happened (play statistics_1). */
  consumeTick() {
    if (!this.tickPending) return false
    this.tickPending = false
    return true
  }

  toFrame(labels: StatisticsLabels): StatisticsFrame {
    const playerCount = Math.min(
      2,
      Math.max(1, this.input?.players.length ?? 1),
    ) as 1 | 2
    const players = []
    for (let p = 0; p < playerCount; p += 1) {
      const counts = emptyShown()
      const points = emptyShown()
      for (const level of TANK_LEVELS) {
        const count = this.shownCount(p, level)
        counts[level] = count
        points[level] = count < 0 ? -1 : count * TANK_KILL_SCORE[level]
      }
      players.push({
        score: this.input?.players[p]?.score ?? 0,
        counts,
        points,
        total: this.shownTotal(p),
      })
    }
    return {
      stageLabel: this.input?.stageLabel ?? '01',
      playerCount,
      labels,
      players,
    }
  }

  private shownCount(player: number, level: TankLevel) {
    const levelIndex = TANK_LEVELS.indexOf(level)
    return this.shown[player]?.[levelIndex] ?? -1
  }

  private shownTotal(player: number) {
    if (!this.showTotal) return -1
    const row = this.shown[player]
    if (!row) return -1
    return row.reduce((sum, n) => sum + Math.max(0, n), 0)
  }

  private step(dt: number): number {
    const phase = this.phase
    switch (phase.kind) {
      case 'intro': {
        const left = phase.remaining - dt
        if (left > 0) {
          this.phase = { kind: 'intro', remaining: left }
          return 0
        }
        this.phase = {
          kind: 'level-gap',
          remaining: LEVEL_GAP_MS,
          levelIndex: 0,
        }
        return -left
      }
      case 'level-gap': {
        const left = phase.remaining - dt
        if (left > 0) {
          this.phase = { ...phase, remaining: left }
          return 0
        }
        this.beginLevel(phase.levelIndex)
        // A tally tick may have fired — wait a frame before catching up.
        return this.tickPending ? 0 : -left
      }
      case 'count': {
        const left = phase.remaining - dt
        if (left > 0) {
          this.phase = { ...phase, remaining: left }
          return 0
        }
        this.advanceCount(phase.levelIndex)
        return 0
      }
      case 'after-level': {
        const left = phase.remaining - dt
        if (left > 0) {
          this.phase = { ...phase, remaining: left }
          return 0
        }
        const next = phase.levelIndex + 1
        if (next < TANK_LEVELS.length) {
          this.phase = {
            kind: 'level-gap',
            remaining: LEVEL_GAP_MS,
            levelIndex: next,
          }
        } else {
          this.phase = { kind: 'before-total', remaining: BEFORE_TOTAL_MS }
        }
        return -left
      }
      case 'before-total': {
        const left = phase.remaining - dt
        if (left > 0) {
          this.phase = { kind: 'before-total', remaining: left }
          return 0
        }
        this.showTotal = true
        this.tickPending = true
        // Drop leftover dt so a long frame cannot skip the hold entirely.
        this.phase = { kind: 'hold', remaining: HOLD_MS }
        return 0
      }
      case 'hold': {
        const left = phase.remaining - dt
        if (left > 0) {
          this.phase = { kind: 'hold', remaining: left }
          return 0
        }
        this.phase = { kind: 'done' }
        return -left
      }
      default:
        return 0
    }
  }

  private beginLevel(levelIndex: number) {
    if (!this.input) return
    const level = TANK_LEVELS[levelIndex]
    const targets = this.input.players.map((player) => player.kills[level])
    const max = Math.max(0, ...targets)

    if (max === 0) {
      // Zero kills reveal immediately (reference still ticks the sound).
      for (let p = 0; p < this.shown.length; p += 1) {
        this.shown[p][levelIndex] = 0
      }
      this.tickPending = true
      this.phase = {
        kind: 'after-level',
        remaining: AFTER_LEVEL_MS,
        levelIndex,
      }
      return
    }

    for (let p = 0; p < this.shown.length; p += 1) {
      this.shown[p][levelIndex] = 0
    }
    // First non-zero tick happens here; leftover dt waits for the next frame.
    this.advanceCount(levelIndex)
  }

  private advanceCount(levelIndex: number) {
    if (!this.input) return
    const level = TANK_LEVELS[levelIndex]
    const targets = this.input.players.map((player) => player.kills[level])
    const max = Math.max(0, ...targets)
    const current = Math.max(0, ...this.shown.map((row) => row[levelIndex]))
    const next = current + 1

    for (let p = 0; p < this.shown.length; p += 1) {
      this.shown[p][levelIndex] = Math.min(next, targets[p])
    }
    this.tickPending = true

    if (next >= max) {
      this.phase = {
        kind: 'after-level',
        remaining: AFTER_LEVEL_MS,
        levelIndex,
      }
    } else {
      this.phase = {
        kind: 'count',
        remaining: COUNT_TICK_MS,
        levelIndex,
      }
    }
  }
}

function emptyShown(): Record<TankLevel, number> {
  return { basic: -1, fast: -1, power: -1, armor: -1 }
}
