import { POWER_UP_SIZE, type PowerUpKind } from './constants'

export interface PowerUp {
  kind: PowerUpKind
  x: number
  y: number
  w: number
  h: number
  vy: number
}

interface DropTable {
  kind: PowerUpKind
  weight: number
}

const DROPS: DropTable[] = [
  { kind: 'divide', weight: 16 },
  { kind: 'eight', weight: 5 },
  { kind: 'blaster', weight: 9 },
  { kind: 'slow', weight: 7 },
  { kind: 'fast', weight: 6 },
  { kind: 'attach', weight: 7 },
  { kind: 'twin', weight: 5 },
  { kind: 'mini', weight: 6 },
  { kind: 'grow', weight: 10 },
  { kind: 'laser', weight: 9 },
  { kind: 'phantom', weight: 4 },
  { kind: 'catcher', weight: 6 },
  { kind: 'life', weight: 3 },
  { kind: 'flash', weight: 4 },
  { kind: 'x2', weight: 6 },
  { kind: 'x3', weight: 3 },
]

export function createPowerUp(
  kind: PowerUpKind,
  x: number,
  y: number,
  fallSpeed: number,
): PowerUp {
  return {
    kind,
    x,
    y,
    w: POWER_UP_SIZE,
    h: POWER_UP_SIZE,
    vy: fallSpeed,
  }
}

interface DropContext {
  /** Flash only makes sense while something is roaming the field. */
  critters: boolean
  /** Secret stages rain score multipliers. */
  secret: boolean
}

/** Picks a power-up kind, with the rare ones kept rare. */
export function randomPowerUpKind(
  random: () => number,
  context: DropContext,
): PowerUpKind {
  let total = 0
  const table: DropTable[] = []

  for (const drop of DROPS) {
    if (drop.kind === 'flash' && !context.critters) continue
    const weight =
      context.secret && (drop.kind === 'x2' || drop.kind === 'x3')
        ? drop.weight * 6
        : drop.weight
    table.push({ kind: drop.kind, weight })
    total += weight
  }

  let roll = random() * total
  for (const drop of table) {
    roll -= drop.weight
    if (roll <= 0) return drop.kind
  }
  return table[table.length - 1].kind
}
