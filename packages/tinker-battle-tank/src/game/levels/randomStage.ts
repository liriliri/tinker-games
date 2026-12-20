import clamp from 'licia/clamp'
import seedRandom from 'licia/seedRandom'
import { FIELD_BLOCKS } from '../constants'
import type { StageDefinition } from './stages'

type Rnd = () => number

const BRICK_FULL = ['Bf', 'BF', 'Bc'] as const
const BRICK_PART = [
  'B3',
  'B7',
  'Be',
  'B6',
  'B9',
  'Ba',
  'B5',
  'B8',
  'B4',
] as const
const STEEL_CODES = ['Tf', 'T3', 'Tc', 'T5', 'Ta'] as const

/** Menu / curtain / HUD label for the endless random mode. */
export const ENDLESS_STAGE_SELECT = 0

/** Campaign select index → STAGES index (menu 01 → stages[0]). */
export function campaignIndexFromSelect(select: number) {
  return select - 1
}

export function isEndlessSelect(select: number) {
  return select === ENDLESS_STAGE_SELECT
}

/** Menu entries: 00 (endless) + every campaign stage. */
export function stageSelectCount(campaignStages: number) {
  return campaignStages + 1
}

/**
 * Builds a playable 13×13 Battle City map from `seed`.
 * `round` scales density and enemy composition for endless continue.
 */
export function generateRandomStage(seed: number, round = 0): StageDefinition {
  const rand = seedRandom(seed >>> 0, 0, 1, true)
  const grid = blankGrid()

  paintClusters(grid, rand, round)
  paintEagleFortress(grid)
  clearSpawnLanes(grid)

  const difficulty = clamp(1 + Math.floor(round / 3), 1, 4) as 1 | 2 | 3 | 4

  return {
    name: '0',
    difficulty,
    map: grid.map((row) => row.join(' ')),
    bots: buildBotWave(rand, round),
  }
}

function blankGrid(): string[][] {
  return Array.from({ length: FIELD_BLOCKS }, () =>
    Array.from({ length: FIELD_BLOCKS }, () => 'X'),
  )
}

/** Classic brick nest around the eagle at (6, 12). */
function paintEagleFortress(grid: string[][]) {
  grid[11][5] = 'B8'
  grid[11][6] = 'Bc'
  grid[11][7] = 'B4'
  grid[12][5] = 'Ba'
  grid[12][6] = 'E'
  grid[12][7] = 'B5'
}

/** Keep bot / player spawn cells open so tanks are not born inside walls. */
function clearSpawnLanes(grid: string[][]) {
  const clear = (col: number, row: number) => {
    if (row < 0 || row >= FIELD_BLOCKS || col < 0 || col >= FIELD_BLOCKS) return
    // Never wipe the eagle nest bricks.
    if (row >= 11 && col >= 5 && col <= 7) return
    grid[row][col] = 'X'
  }

  for (const x of [0, 6, 12]) {
    clear(x, 0)
    clear(x, 1)
    clear(x - 1, 0)
    clear(x + 1, 0)
  }

  for (const x of [4, 8]) {
    clear(x, 12)
    clear(x, 11)
  }
  // Keep a short approach lane above the nest open.
  clear(6, 10)
}

function paintClusters(grid: string[][], rand: Rnd, round: number) {
  const brickChance = 0.22 + Math.min(round, 12) * 0.008
  const steelChance = 0.06 + Math.min(round, 12) * 0.004
  const softChance = 0.14
  // Whole-map winter roll — a few stray S tiles otherwise force snow every round.
  const winterMap = rand() < 0.22

  // Scattered blocks.
  for (let row = 0; row < FIELD_BLOCKS; row += 1) {
    for (let col = 0; col < FIELD_BLOCKS; col += 1) {
      if (isReserved(col, row)) continue
      const roll = rand()
      if (roll < steelChance) {
        grid[row][col] = pick(STEEL_CODES, rand)
      } else if (roll < steelChance + brickChance) {
        grid[row][col] =
          rand() < 0.55 ? pick(BRICK_FULL, rand) : pick(BRICK_PART, rand)
      } else if (roll < steelChance + brickChance + softChance) {
        const soft = rand()
        if (winterMap) {
          // Winter: snow-heavy soft terrain, still some forest / river.
          if (soft < 0.25) grid[row][col] = 'F'
          else if (soft < 0.85) grid[row][col] = 'S'
          else grid[row][col] = 'R'
        } else if (soft < 0.62) {
          grid[row][col] = 'F'
        } else {
          grid[row][col] = 'R'
        }
      }
    }
  }

  // A few larger brick / forest blobs so the map is not pure noise.
  const blobs = 4 + Math.floor(rand() * 5)
  for (let i = 0; i < blobs; i += 1) {
    const cx = 1 + Math.floor(rand() * (FIELD_BLOCKS - 2))
    const cy = 1 + Math.floor(rand() * (FIELD_BLOCKS - 3))
    const kind = rand()
    const fill =
      kind < 0.5
        ? pick(BRICK_FULL, rand)
        : kind < 0.75
          ? 'F'
          : pick(STEEL_CODES, rand)
    const radius = 1 + Math.floor(rand() * 2)
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (dx * dx + dy * dy > radius * radius + 0.5) continue
        if (rand() < 0.35) continue
        const col = cx + dx
        const row = cy + dy
        if (col < 0 || col >= FIELD_BLOCKS || row < 0 || row >= FIELD_BLOCKS)
          continue
        if (isReserved(col, row)) continue
        grid[row][col] = fill
      }
    }
  }
}

function isReserved(col: number, row: number) {
  // Eagle nest + immediate surround (fortress painted later).
  if (row >= 11 && col >= 5 && col <= 7) return true
  if (row === 10 && col === 6) return true
  // Bot spawn pads.
  if (row <= 1 && (col <= 1 || (col >= 5 && col <= 7) || col >= 11)) return true
  // Player spawn pads.
  if (row >= 11 && (col === 4 || col === 8 || col === 3 || col === 9))
    return true
  return false
}

function buildBotWave(rand: Rnd, round: number): string[] {
  // Always 20 tanks; mix shifts toward armor / power as rounds climb.
  let basic = 14
  let fast = 4
  let power = 1
  let armor = 1

  const shift = Math.min(round, 16)
  basic = Math.max(2, basic - shift)
  fast += Math.floor(shift * 0.35)
  power += Math.floor(shift * 0.3)
  armor += Math.floor(shift * 0.35)

  let total = basic + fast + power + armor
  while (total > 20) {
    if (basic > 2) {
      basic -= 1
    } else if (fast > 2) {
      fast -= 1
    } else if (power > 1) {
      power -= 1
    } else {
      armor -= 1
    }
    total -= 1
  }
  while (total < 20) {
    const roll = rand()
    if (roll < 0.35) basic += 1
    else if (roll < 0.6) fast += 1
    else if (roll < 0.8) power += 1
    else armor += 1
    total += 1
  }

  const wave: string[] = []
  if (armor > 0) wave.push(`${armor}*armor`)
  if (power > 0) wave.push(`${power}*power`)
  if (fast > 0) wave.push(`${fast}*fast`)
  if (basic > 0) wave.push(`${basic}*basic`)
  return wave
}

function pick<T extends string>(list: readonly T[], rand: Rnd): T {
  return list[Math.floor(rand() * list.length)]!
}
