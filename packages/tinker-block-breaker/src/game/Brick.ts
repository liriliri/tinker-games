import {
  BRICK_COLS,
  BRICK_GAP,
  BRICK_H,
  BRICK_LEFT,
  BRICK_ROW_STEP,
  BRICK_TOP,
  BRICK_W,
  MAX_BRICK_ROWS,
  PHANTOM_RESPAWN,
  type BrickKind,
} from './constants'

export interface Brick {
  id: number
  kind: BrickKind
  col: number
  row: number
  x: number
  y: number
  w: number
  h: number
  /** Hits still needed to break it. */
  hp: number
  /** Index into the rainbow palette, used by normal bricks. */
  color: number
  /** A broken brick shrinks away instead of vanishing at once. */
  fading: boolean
  fade: number
  /** Seconds until a hidden brick appears; 0 means it is on the field. */
  dormant: number
  /** Seconds a secret brick stays; Infinity for every other kind. */
  ttl: number
}

type HitResult = 'none' | 'hit' | 'broken'

export interface SecretTiming {
  appearAt: number
  duration: number
}

const KIND_BY_CHAR: Record<string, BrickKind> = {
  T: 'tough',
  X: 'solid',
  P: 'phantom',
  B: 'bomb',
  V: 'plague',
  G: 'gold',
  S: 'secret',
}

/** Colours of normal bricks, a to f. */
const NORMAL_CHARS = 'abcdef'

/** Bricks that have to go before the stage is cleared. */
const BREAKABLE = new Set<BrickKind>([
  'normal',
  'tough',
  'bomb',
  'plague',
  'gold',
])

function cellKey(row: number, col: number): number {
  return row * BRICK_COLS + col
}

function brickCenter(row: number, col: number): { x: number; y: number } {
  return {
    x: BRICK_LEFT + col * (BRICK_W + BRICK_GAP) + BRICK_W / 2,
    y: BRICK_TOP + row * BRICK_ROW_STEP,
  }
}

export class BrickField {
  readonly bricks: Brick[] = []
  private readonly grid = new Map<number, Brick>()
  private readonly respawns: {
    row: number
    col: number
    color: number
    time: number
  }[] = []
  private nextId = 1

  /**
   * Builds a field from rows of characters: a to f are normal bricks in the
   * six rainbow colours, T tough, X solid, P phantom, B bomb, V plague,
   * G gold, S the spot where the secret brick shows up.
   */
  static fromCells(cells: string[], secret?: SecretTiming): BrickField {
    const field = new BrickField()
    cells.forEach((line, row) => {
      for (let col = 0; col < line.length && col < BRICK_COLS; col++) {
        const char = line[col]
        const kind = KIND_BY_CHAR[char]
        if (kind) {
          field.add(kind, row, col)
          continue
        }
        const color = NORMAL_CHARS.indexOf(char)
        if (color >= 0) field.add('normal', row, col, color)
      }
    })

    if (secret) {
      for (const brick of field.bricks) {
        if (brick.kind !== 'secret') continue
        brick.dormant = secret.appearAt
        brick.ttl = secret.duration
      }
    }

    return field
  }

  /** Adds a brick, or returns null when the cell is taken or off the grid. */
  add(kind: BrickKind, row: number, col: number, color = 0): Brick | null {
    if (col < 0 || col >= BRICK_COLS || row < 0 || row >= MAX_BRICK_ROWS)
      return null
    if (this.grid.has(cellKey(row, col))) return null

    const center = brickCenter(row, col)
    const brick: Brick = {
      id: this.nextId++,
      kind,
      col,
      row,
      x: center.x,
      y: center.y,
      w: BRICK_W,
      h: BRICK_H,
      hp: kind === 'tough' ? 2 : 1,
      color,
      fading: false,
      fade: 0,
      dormant: 0,
      ttl: Infinity,
    }

    this.bricks.push(brick)
    this.grid.set(cellKey(row, col), brick)
    return brick
  }

  at(row: number, col: number): Brick | undefined {
    return this.grid.get(cellKey(row, col))
  }

  isFree(row: number, col: number): boolean {
    if (col < 0 || col >= BRICK_COLS || row < 0 || row >= MAX_BRICK_ROWS)
      return false
    return !this.grid.has(cellKey(row, col))
  }

  /** The eight cells around a brick that hold a brick. */
  neighbors(brick: Brick): Brick[] {
    const found: Brick[] = []
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue
        const other = this.at(brick.row + dr, brick.col + dc)
        if (other) found.push(other)
      }
    }
    return found
  }

  /** Damages a brick and reports what the hit did. */
  hit(brick: Brick, damage: number): HitResult {
    if (brick.fading || brick.dormant > 0) return 'none'
    if (brick.kind === 'solid') return 'none'

    brick.hp -= damage
    if (brick.hp > 0) return 'hit'

    brick.hp = 0
    brick.fading = true
    brick.fade = 0
    this.grid.delete(cellKey(brick.row, brick.col))
    if (brick.kind === 'phantom') {
      this.respawns.push({
        row: brick.row,
        col: brick.col,
        color: brick.color,
        time: PHANTOM_RESPAWN,
      })
    }
    return 'broken'
  }

  /** Breakable bricks still standing. */
  get remaining(): number {
    let count = 0
    for (const brick of this.bricks) {
      if (!brick.fading && BREAKABLE.has(brick.kind)) count++
    }
    return count
  }

  /** Phantom bricks waiting to pop back. */
  get pendingRespawns(): number {
    return this.respawns.length
  }

  update(dt: number): void {
    for (let i = this.bricks.length - 1; i >= 0; i--) {
      const brick = this.bricks[i]

      if (brick.fading) {
        brick.fade += dt
        if (brick.fade > 0.28) this.bricks.splice(i, 1)
        continue
      }

      if (brick.dormant > 0) {
        brick.dormant -= dt
        continue
      }

      if (brick.kind === 'secret') {
        brick.ttl -= dt
        if (brick.ttl <= 0) {
          this.grid.delete(cellKey(brick.row, brick.col))
          this.bricks.splice(i, 1)
        }
      }
    }

    for (let i = this.respawns.length - 1; i >= 0; i--) {
      const respawn = this.respawns[i]
      respawn.time -= dt
      if (respawn.time > 0) continue
      this.respawns.splice(i, 1)
      this.add('phantom', respawn.row, respawn.col, respawn.color)
    }
  }
}
