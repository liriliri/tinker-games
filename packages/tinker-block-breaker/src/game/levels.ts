import clamp from 'licia/clamp'
import seedRandom from 'licia/seedRandom'
import { BRICK_COLS, LEVEL_COUNT, type CritterKind } from './constants'
import type { SecretTiming } from './Brick'

export interface LevelDef {
  /** Rows of BRICK_COLS cells; see BrickField.fromCells for the alphabet. */
  rows: string[]
  critters: CritterKind[]
  secret?: SecretTiming
  /** 0 for a normal stage, otherwise the guardian waiting on it. */
  guardianTier: number
  /** Chance that a broken brick drops a power-up. */
  drop: number
  /** Speed multiplier of every ball on this stage. */
  speed: number
}

type Mask = boolean[][]

function full(rows: number): Mask {
  return Array.from({ length: rows }, () => Array(COLS).fill(true))
}

/**
 * Every family paints the left half and mirrors it, so a stage always reads
 * as a designed pattern rather than as noise.
 */
interface Family {
  build: (random: () => number, rows: number) => Mask
  /** Whether the rainbow runs across the columns instead of down the rows. */
  byColumn?: boolean
}

const COLS = BRICK_COLS
const CENTER = (COLS - 1) / 2

const FAMILIES: Family[] = [
  { build: (_random, rows) => full(rows) },
  {
    build: (_random, rows) =>
      Array.from({ length: rows }, (_, r) =>
        Array.from({ length: COLS }, (_, c) => (r + c) % 2 === 0),
      ),
  },
  {
    build: (_random, rows) =>
      Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) => (Math.floor(r / 2) + Math.floor(c / 2)) % 2 === 0,
        ),
      ),
    byColumn: true,
  },
  {
    build: (_random, rows) => {
      const mid = (rows - 1) / 2
      return Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) =>
            Math.abs(c - CENTER) + Math.abs(r - mid) * 0.9 <= COLS * 0.46,
        ),
      )
    },
  },
  {
    build: (_random, rows) =>
      Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) => Math.min(r, rows - 1 - r, c, COLS - 1 - c) % 2 === 0,
        ),
      ),
  },
  {
    build: (random, rows) => {
      const phase = random() * Math.PI
      return Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) =>
            Math.abs(c - CENTER) <=
            1 + COLS * 0.36 * Math.abs(Math.sin(r * 0.8 + phase)),
        ),
      )
    },
  },
  {
    build: (_random, rows) =>
      Array.from({ length: rows }, () =>
        Array.from({ length: COLS }, (_, c) => Math.floor(c / 2) % 2 === 0),
      ),
    byColumn: true,
  },
  {
    build: (_random, rows) =>
      Array.from({ length: rows }, (_, r) =>
        Array.from({ length: COLS }, (_, c) => (r + c) % 3 !== 0),
      ),
  },
  {
    build: (_random, rows) =>
      Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) => Math.abs(c - CENTER) <= r * COLS * 0.075 + 0.6,
        ),
      ),
  },
  {
    build: (_random, rows) => {
      const mid = (rows - 1) / 2
      const span = COLS * 0.46
      const reach = span / Math.max(mid, 1)
      return Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) => Math.abs(c - CENTER) <= span - Math.abs(r - mid) * reach,
        ),
      )
    },
  },
  {
    build: (_random, rows) => {
      const mid = (rows - 1) / 2
      return Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) => Math.abs(c - CENTER) <= 1.5 || Math.abs(r - mid) <= 0.6,
        ),
      )
    },
  },
  {
    build: (random, rows) =>
      Array.from({ length: rows }, () => {
        const width = Math.floor(random() * COLS * 0.6)
        return Array.from(
          { length: COLS },
          (_, c) => Math.abs(c - CENTER) < width,
        )
      }),
  },
  {
    build: (random, rows) => {
      const half = Array.from({ length: COLS }, () => random() < 0.62)
      return Array.from({ length: rows }, () =>
        Array.from({ length: COLS }, (_, c) => half[Math.min(c, COLS - 1 - c)]),
      )
    },
  },
  {
    build: (_random, rows) =>
      Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) => Math.abs(c - CENTER) <= 1 + (r % 4) * COLS * 0.12,
        ),
      ),
  },
  {
    build: (_random, rows) =>
      Array.from({ length: rows }, (_, r) =>
        Array.from(
          { length: COLS },
          (_, c) => Math.abs(c - CENTER) >= COLS * 0.26 - (r % 3) * COLS * 0.09,
        ),
      ),
  },
]

/** The first stages are hand-built, each one introducing a new brick. */
const HAND_BUILT: Record<number, { rows: string[]; secret?: SecretTiming }> = {
  1: { rows: ['aaaaaaaaaaaaaa', 'bbbbbbbbbbbbbb', 'cccccccccccccc'] },
  2: {
    rows: [
      'a.a.a.a.a.a.a.',
      '.b.b.b.b.b.b.b',
      'c.c.c.c.c.c.c.',
      '.d.d.d.d.d.d.d',
      'e.e.e.e.e.e.e.',
    ],
  },
  3: {
    rows: [
      '..aaaaaaaaaa..',
      '.bbTTTTTTTTbb.',
      '.cccccccccccc.',
      '..dddddddddd..',
    ],
  },
  4: {
    rows: [
      'XaaaaaaaaaaaaX',
      'bbbbbbbbbbbbbb',
      'ccXccccccccXcc',
      'dddddddddddddd',
    ],
  },
  5: {
    rows: [
      '..aaaaaaaaaa..',
      '.bbBaaaaaaBbb.',
      '.cccccccccccc.',
      '..dddddddddd..',
    ],
  },
  6: {
    rows: [
      'PPPPPPPPPPPPPP',
      '.aaaaaaaaaaaa.',
      '.bbbbbbbbbbbb.',
      '.cccccccccccc.',
      'PPPPPPPPPPPPPP',
    ],
  },
  7: {
    rows: [
      '..aaaaaaaaaa..',
      '.bVVaaaaaaVVb.',
      '.cccccccccccc.',
      '..dddddddddd..',
    ],
  },
  8: {
    rows: [
      'aaaaaaaaaaaaaa',
      'b.b.b.b.b.b.b.',
      'cccccccccccccc',
      '......S.......',
      'dddddddddddddd',
    ],
    secret: { appearAt: 5, duration: 16 },
  },
  9: {
    rows: [
      '.a.a.a..a.a.a.',
      'bbbbbbbbbbbbbb',
      'cTTcBBccBBcTTc',
      'dddddddddddddd',
      '.e.X..ee..X.e.',
    ],
  },
  10: {
    rows: [
      'PPaaaaaaaaaaPP',
      'bbbbbbbbbbbbbb',
      'cVBcTTccTTcBVc',
      'dddddddddddddd',
      'e.eG..ee..Ge.e',
    ],
  },
}

const GUARDIAN_LAYOUTS: string[][] = [
  [
    '..............',
    '..............',
    '..............',
    '..............',
    '..............',
    '.aa.aa..aa.aa.',
    'bbbbbbbbbbbbbb',
    'c.c.TT..TT.c.c',
    'dddddddddddddd',
  ],
  [
    '..............',
    '..............',
    '..............',
    '..............',
    '..............',
    'aa..aa..aa..aa',
    'b.bbTTbbTTbb.b',
    'ccccXXccXXcccc',
    'dddddddddddddd',
  ],
  [
    '..............',
    '..............',
    '..............',
    '..............',
    '..............',
    '.a.a..aa..a.a.',
    'bbBbbbBBbbbBbb',
    'c.c.cc..cc.c.c',
    'ddTTddTTddTTdd',
  ],
]

const CRITTER_ORDER: { kind: CritterKind; from: number }[] = [
  { kind: 'drifter', from: 9 },
  { kind: 'darter', from: 16 },
  { kind: 'breaker', from: 30 },
  { kind: 'exploder', from: 40 },
  { kind: 'bricklayer', from: 55 },
]

/**
 * licia shuffles with Math.random, but a stage has to look the same every
 * time it is played, so the order is drawn from the level's own generator.
 */
function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = items.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const swap = copy[i]
    copy[i] = copy[j]
    copy[j] = swap
  }
  return copy
}

function countCells(mask: Mask): number {
  let count = 0
  for (const row of mask) for (const cell of row) if (cell) count++
  return count
}

/** A pattern that came out too thin gets its lower rows filled in. */
function ensureDensity(mask: Mask): Mask {
  const filled = countCells(mask)
  const wanted = COLS * 3
  if (filled >= wanted) return mask

  for (let r = mask.length - 1; r >= 0 && countCells(mask) < wanted; r--) {
    for (let c = 0; c < COLS / 2; c++) {
      if (mask[r][c]) continue
      mask[r][c] = true
      mask[r][COLS - 1 - c] = true
    }
  }
  return mask
}

function generate(level: number): LevelDef {
  const random = seedRandom(level * 7919 + 17)
  const world = level <= 100 ? 1 : 2
  const tier = Math.floor((level - 1) / 20)
  const hard = tier + (world === 2 ? 3 : 0)

  if (level % 20 === 0) {
    const layout = GUARDIAN_LAYOUTS[(level / 20 - 1) % GUARDIAN_LAYOUTS.length]
    return {
      rows: layout.slice(),
      critters: [],
      guardianTier: level / 20,
      drop: 0.3,
      speed: speedOf(level),
    }
  }

  // Fourteen columns hold about forty percent more bricks than ten did, so
  // a stage gets fewer rows to stay as long to clear as it used to be.
  const rows = clamp(
    6 + Math.floor(hard * 0.45) + Math.floor(random() * 3),
    5,
    10,
  )
  const family =
    FAMILIES[(level * 5 + Math.floor(random() * 3)) % FAMILIES.length]
  const mask = ensureDensity(family.build(random, rows))
  const offset = Math.floor(random() * 6)

  const grid: string[][] = mask.map((line, r) =>
    line.map((cell, c) => {
      if (!cell) return '.'
      const color = family.byColumn
        ? (Math.floor(c / 2) + r + offset) % 6
        : (r + offset) % 6
      return 'abcdef'[color]
    }),
  )

  // Special bricks are scattered over the pattern, never in a way that walls
  // a pocket off: solids keep clear of the top rows and of each other.
  const cells = shuffle(
    mask.flatMap((line, r) =>
      line.map((_, c) => ({ r, c })).filter((_, c) => line[c]),
    ),
    random,
  )
  const used = new Set<string>()
  const taken = (r: number, c: number) => used.has(r + ':' + c)
  const touches = (r: number, c: number, char: string) => {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const other = grid[r + dr]?.[c + dc]
        if (other === char) return true
      }
    }
    return false
  }
  const place = (
    count: number,
    char: string,
    accept: (r: number, c: number) => boolean,
  ) => {
    let left = count
    for (const cell of cells) {
      if (left <= 0) break
      if (taken(cell.r, cell.c) || !accept(cell.r, cell.c)) continue
      if (char === 'X' || char === 'B') {
        if (touches(cell.r, cell.c, char)) continue
      }
      grid[cell.r][cell.c] = char
      used.add(cell.r + ':' + cell.c)
      left--
    }
  }

  place(Math.min(1 + Math.floor(hard * 1.1), 10), 'X', (r) => r >= 2)
  place(Math.min(2 + hard * 2, 18), 'T', () => true)
  place(Math.min(1 + Math.floor(hard * 0.7), 7), 'B', () => true)
  if (hard >= 2)
    place(Math.min(1 + Math.floor(hard / 2), 4), 'V', (r) => r >= 1)
  if (hard >= 1) place(Math.min(2 + hard * 2, 12), 'P', () => true)
  if (hard >= 1) place(1 + (level % 2), 'G', () => true)

  let secret: SecretTiming | undefined
  if (level >= 3 && level % 4 === 3) {
    const mid = Math.floor(COLS / 2)
    let spot: { r: number; c: number } | undefined
    for (let r = rows - 1; r >= Math.max(rows - 4, 0) && !spot; r--) {
      for (let c = mid - 3; c <= mid + 2 && !spot; c++) {
        if (grid[r][c] === '.') spot = { r, c }
      }
    }
    if (!spot) {
      const r = rows - 1
      const c = mid - 1 + (level % 2)
      if (grid[r][c] !== 'X') spot = { r, c }
    }
    if (spot) {
      grid[spot.r][spot.c] = 'S'
      secret = { appearAt: 8 + Math.floor(random() * 10), duration: 14 }
    }
  }

  const allowed = CRITTER_ORDER.filter((entry) => level >= entry.from)
  const critters: CritterKind[] = []
  if (allowed.length > 0) {
    const count = Math.min(1 + Math.floor(level / 30), 4)
    for (let i = 0; i < count; i++) {
      const pick = allowed[Math.floor(random() * random() * allowed.length)]
      critters.push(pick.kind)
    }
  }

  return {
    rows: grid.map((line) => line.join('')),
    critters,
    secret,
    guardianTier: 0,
    drop: Math.min(0.16 + hard * 0.008, 0.26),
    speed: speedOf(level),
  }
}

function speedOf(level: number): number {
  return 1 + (level - 1) * 0.0005 + (level > 100 ? 0.06 : 0)
}

/** The layout of a stage, from 1 to LEVEL_COUNT. */
export function levelAt(level: number): LevelDef {
  const stage = clamp(Math.round(level), 1, LEVEL_COUNT)
  const hand = HAND_BUILT[stage]
  if (hand) {
    return {
      rows: hand.rows.slice(),
      critters: stage >= 9 ? ['drifter'] : [],
      secret: hand.secret,
      guardianTier: 0,
      drop: 0.2,
      speed: speedOf(stage),
    }
  }
  return generate(stage)
}

/**
 * The bonus stage behind a star brick: gold everywhere and multipliers
 * raining down. Losing a ball here costs nothing.
 */
export function secretLevelAt(level: number): LevelDef {
  const flip = level % 2 === 0
  const gap = flip ? 'GG.GGGG.GG.GG.' : 'GGG.GG.GGG.GG.'
  return {
    rows: ['GGGGGGGGGGGGGG', gap, 'GGGGGGGGGGGGGG', gap, 'GGGGGGGGGGGGGG'],
    critters: [],
    guardianTier: 0,
    drop: 0.5,
    speed: speedOf(level),
  }
}
