import {
  ARR_RATE,
  BOARD_WIDTH,
  DAS_DELAY,
  GARBAGE_CAP_PER_LOCK,
  HARD_DROP_SCORE,
  HIDDEN_ROWS,
  LOCK_DELAY,
  MAX_LOCK_RESETS,
  MIN_GRAVITY_INTERVAL,
  SOFT_DROP_INTERVAL,
  SOFT_DROP_SCORE,
} from './constants'
import { Board } from './board'
import { BagRandomizer } from './randomizer'
import { PIECES, pieceCells, type PieceType } from './tetromino'
import { tryRotate, type Rotation } from './srs'
import {
  attackForClear,
  classifyTSpin,
  perfectClearPoints,
  scoreForClear,
  type TSpinKind,
} from './scoring'

export type Action =
  'left' | 'right' | 'softDrop' | 'rotateCW' | 'rotateCCW' | 'hardDrop' | 'hold'

export interface ClearEvent {
  rows: number[]
  lines: number
  tSpin: TSpinKind
  b2b: boolean
  combo: number
  perfectClear: boolean
  scoreGain: number
  attack: number
}

interface PlayerEvents {
  onSpawn?: (player: Player) => void
  onLock?: (player: Player) => void
  onClear?: (player: Player, event: ClearEvent) => void
  onSpin?: (player: Player, tSpin: TSpinKind) => void
  onHold?: (player: Player) => void
  onLevelUp?: (player: Player, level: number) => void
  onLost?: (player: Player) => void
  onGarbage?: (player: Player, rows: number) => void
}

interface PlayerOptions {
  /** Seed of the piece sequence; the same seed yields the same pieces. */
  seed: number
  linesPerLevel: number
  maxLevel: number
  /** Versus mode lets the match drive the level for both players at once. */
  sharedLevel?: boolean
  /** Hole placement for incoming garbage; shared so a match stays fair. */
  garbageRng?: () => number
}

const ACTIONS: Action[] = [
  'left',
  'right',
  'softDrop',
  'rotateCW',
  'rotateCCW',
  'hardDrop',
  'hold',
]

export class Player {
  readonly board = new Board()
  readonly events: PlayerEvents = {}

  nextQueue: PieceType[] = []
  holdType: PieceType | null = null
  canHold = true

  piece: PieceType | null = null
  rotation: Rotation = 0
  pieceX = 0
  pieceY = 0

  score = 0
  lines = 0
  level = 1
  combo = 0
  b2bActive = false
  piecesPlaced = 0
  lost = false

  /** Garbage rows waiting to be pushed into this board, in batches. */
  pendingGarbage: number[] = []
  pendingGarbageTotal = 0

  private readonly seed: number
  private readonly bag: BagRandomizer
  private readonly linesPerLevel: number
  private readonly maxLevel: number
  private readonly sharedLevel: boolean
  private garbageRng: () => number
  private readonly held: Record<Action, boolean> = {
    left: false,
    right: false,
    softDrop: false,
    rotateCW: false,
    rotateCCW: false,
    hardDrop: false,
    hold: false,
  }
  private readonly queued = new Set<Action>()
  private fallTimer = 0
  private lockTimer = 0
  private lockResets = 0
  private moveDir = 0
  private dasTimer = 0
  private arrTimer = 0
  private lastMoveWasRotation = false
  private lastKickIndex = -1
  private pendingTSpin: TSpinKind = 'none'

  constructor(options: PlayerOptions) {
    this.seed = options.seed
    this.bag = new BagRandomizer(options.seed)
    this.linesPerLevel = options.linesPerLevel
    this.maxLevel = options.maxLevel
    this.sharedLevel = options.sharedLevel ?? false
    this.garbageRng = options.garbageRng ?? Math.random
    for (let i = 0; i < 5; i++) {
      this.nextQueue.push(this.bag.next())
    }
    // The board needs a piece on screen before the first input arrives.
    this.spawnFromQueue()
  }

  /** Wipes the board so the same player can start a fresh round. */
  reset(): void {
    this.board.reset()
    this.nextQueue = []
    this.holdType = null
    this.canHold = true
    this.piece = null
    this.rotation = 0
    this.pieceX = 0
    this.pieceY = 0
    this.score = 0
    this.lines = 0
    this.level = 1
    this.combo = 0
    this.b2bActive = false
    this.piecesPlaced = 0
    this.lost = false
    this.pendingGarbage = []
    this.pendingGarbageTotal = 0
    this.fallTimer = 0
    this.lockTimer = 0
    this.lockResets = 0
    this.moveDir = 0
    this.dasTimer = 0
    this.arrTimer = 0
    this.lastMoveWasRotation = false
    this.lastKickIndex = -1
    this.pendingTSpin = 'none'
    this.releaseAll()
    this.queued.clear()

    // The piece sequence restarts, so both sides of a match stay in sync.
    this.bag.reset()
    for (let i = 0; i < 5; i++) {
      this.nextQueue.push(this.bag.next())
    }
    this.spawnFromQueue()
  }

  setGarbageRng(rng: () => number): void {
    this.garbageRng = rng
  }

  get gravityInterval(): number {
    const base = Math.max(0.001, 0.8 - (this.level - 1) * 0.007)
    return Math.max(MIN_GRAVITY_INTERVAL, Math.pow(base, this.level - 1))
  }

  press(action: Action): void {
    this.held[action] = true
    this.queued.add(action)
  }

  release(action: Action): void {
    this.held[action] = false
  }

  releaseAll(): void {
    for (const action of ACTIONS) {
      this.held[action] = false
    }
  }

  update(dt: number): void {
    if (this.lost) return
    this.handleRotation()
    this.handleHold()
    if (this.piece === null) return
    this.handleHardDrop()
    if (this.piece === null) return
    this.handleHorizontal(dt)
    this.handleGravity(dt)
  }

  setLevel(level: number): void {
    const next = Math.min(this.maxLevel, Math.max(1, level))
    if (next <= this.level) return
    this.level = next
    this.events.onLevelUp?.(this, next)
  }

  /** Rows of garbage pushed onto this board by the opponent's attacks. */
  receiveGarbage(rows: number): void {
    if (rows <= 0) return
    this.pendingGarbage.push(rows)
    this.pendingGarbageTotal += rows
    this.events.onGarbage?.(this, rows)
  }

  private cellsOf(rotation: Rotation): ReturnType<typeof pieceCells> {
    if (this.piece === null) return []
    return pieceCells(this.piece, rotation)
  }

  private canPlace(x: number, y: number, rotation: Rotation): boolean {
    return this.board.canPlace(this.cellsOf(rotation), x, y)
  }

  private handleHorizontal(dt: number): void {
    let dir = 0
    if (this.held.left && !this.held.right) dir = -1
    else if (this.held.right && !this.held.left) dir = 1

    // A tap moves one cell right away; holding shifts into DAS then ARR.
    let tapped = 0
    if (this.queued.has('left') && !this.held.right) {
      if (this.tryMove(-1, 0)) tapped = -1
    }
    if (this.queued.has('right') && !this.held.left) {
      if (this.tryMove(1, 0)) tapped = 1
    }
    this.queued.delete('left')
    this.queued.delete('right')

    if (dir === 0) {
      this.moveDir = 0
      this.dasTimer = 0
      this.arrTimer = 0
      return
    }

    if (dir !== this.moveDir) {
      this.moveDir = dir
      this.dasTimer = 0
      this.arrTimer = 0
      // Releasing one direction while the other is held must not stall.
      if (tapped !== dir) this.tryMove(dir, 0)
      return
    }

    this.dasTimer += dt
    if (this.dasTimer < DAS_DELAY) return
    this.arrTimer += dt
    while (this.arrTimer >= ARR_RATE) {
      this.arrTimer -= ARR_RATE
      if (!this.tryMove(dir, 0)) break
    }
  }

  private handleRotation(): void {
    if (this.queued.has('rotateCW')) {
      this.queued.delete('rotateCW')
      this.rotate(1)
    }
    if (this.queued.has('rotateCCW')) {
      this.queued.delete('rotateCCW')
      this.rotate(-1)
    }
  }

  private handleHold(): void {
    if (!this.queued.has('hold')) return
    this.queued.delete('hold')
    if (!this.canHold || this.piece === null) return
    const current = this.piece
    const swapped = this.holdType
    this.holdType = current
    this.canHold = false
    if (swapped === null) {
      this.spawnFromQueue()
    } else {
      this.spawnPiece(swapped)
    }
    this.events.onHold?.(this)
  }

  private handleHardDrop(): void {
    if (!this.queued.has('hardDrop')) return
    this.queued.delete('hardDrop')
    if (this.piece === null) return
    let distance = 0
    while (this.tryMove(0, 1)) {
      distance++
    }
    this.score += distance * HARD_DROP_SCORE
    this.lockPiece()
  }

  private handleGravity(dt: number): void {
    if (this.piece === null) return
    const soft = this.held.softDrop
    const interval = soft
      ? Math.min(SOFT_DROP_INTERVAL, this.gravityInterval)
      : this.gravityInterval
    this.fallTimer += dt
    while (this.fallTimer >= interval) {
      this.fallTimer -= interval
      if (this.tryMove(0, 1)) {
        if (soft) this.score += SOFT_DROP_SCORE
      } else {
        break
      }
    }
    if (this.piece === null) return

    if (!this.canPlace(this.pieceX, this.pieceY + 1, this.rotation)) {
      this.lockTimer += dt
      if (this.lockTimer >= LOCK_DELAY) {
        this.lockPiece()
      }
    } else {
      this.lockTimer = 0
    }
  }

  private rotate(direction: 1 | -1): void {
    if (this.piece === null) return
    const from = this.rotation
    const to = ((((from + direction) % 4) + 4) % 4) as Rotation
    const result = tryRotate(
      (x, y) => this.canPlace(x, y, to),
      this.piece,
      from,
      to,
      this.pieceX,
      this.pieceY,
      (rotation) => this.cellsOf(rotation),
    )
    if (!result) return
    this.rotation = result.rotation
    this.pieceX = result.x
    this.pieceY = result.y
    this.lastMoveWasRotation = true
    this.lastKickIndex = result.kickIndex
    this.resetLockDelay()
  }

  private tryMove(dx: number, dy: number): boolean {
    if (this.piece === null) return false
    if (!this.canPlace(this.pieceX + dx, this.pieceY + dy, this.rotation)) {
      return false
    }
    this.pieceX += dx
    this.pieceY += dy
    this.lastMoveWasRotation = false
    this.lastKickIndex = -1
    if (dy > 0) {
      // Falling to a new row gives the piece a fresh lock delay window.
      this.lockTimer = 0
    } else {
      this.resetLockDelay()
    }
    return true
  }

  private resetLockDelay(): void {
    if (this.piece === null) return
    if (this.canPlace(this.pieceX, this.pieceY + 1, this.rotation)) return
    if (this.lockResets >= MAX_LOCK_RESETS) return
    this.lockTimer = 0
    this.lockResets++
  }

  private lockPiece(): void {
    if (this.piece === null) return
    const type = this.piece
    const cells = this.cellsOf(this.rotation)
    this.pendingTSpin = classifyTSpin(
      this.board,
      this.pieceX,
      this.pieceY,
      this.rotation,
      this.lastMoveWasRotation,
      this.lastKickIndex,
    )
    this.board.lock(cells, this.pieceX, this.pieceY, type)
    this.piecesPlaced++
    this.piece = null
    this.moveDir = 0
    this.lockTimer = 0
    this.lockResets = 0
    this.fallTimer = 0
    this.events.onLock?.(this)

    const rows = this.board.fullRows()
    if (rows.length > 0) {
      const lines = rows.length
      this.board.clearRows(rows)
      const comboIndex = this.combo
      const result = scoreForClear(
        lines,
        this.pendingTSpin,
        this.level,
        this.b2bActive,
        comboIndex,
      )
      this.score += result.points
      this.lines += lines
      const perfectClear = this.board.isEmptyBoard()
      if (perfectClear) {
        this.score += perfectClearPoints(lines, this.level)
      }
      this.b2bActive = result.difficult
      this.combo = comboIndex + 1
      const attack = attackForClear(
        lines,
        this.pendingTSpin,
        result.b2bApplied,
        this.combo,
        perfectClear,
      )
      this.events.onClear?.(this, {
        rows,
        lines,
        tSpin: this.pendingTSpin,
        b2b: result.b2bApplied,
        combo: this.combo,
        perfectClear,
        scoreGain: result.points,
        attack,
      })
    } else {
      if (this.pendingTSpin !== 'none') {
        this.events.onSpin?.(this, this.pendingTSpin)
        const result = scoreForClear(0, this.pendingTSpin, this.level, false, 0)
        this.score += result.points
      }
      this.combo = 0
    }
    this.pendingTSpin = 'none'

    if (!this.sharedLevel) {
      this.setLevel(1 + Math.floor(this.lines / this.linesPerLevel))
    }

    this.applyPendingGarbage()

    if (this.lost) return
    this.canHold = true
    this.spawnFromQueue()
  }

  private applyPendingGarbage(): void {
    let budget = GARBAGE_CAP_PER_LOCK
    while (this.pendingGarbage.length > 0 && budget > 0 && !this.lost) {
      const rows = Math.min(this.pendingGarbage[0], budget)
      this.pendingGarbage.shift()
      this.pendingGarbageTotal = Math.max(0, this.pendingGarbageTotal - rows)
      budget -= rows
      const hole = Math.floor(this.garbageRng() * BOARD_WIDTH)
      const overflow = this.board.insertGarbage(rows, hole)
      if (overflow) {
        this.lose()
        return
      }
    }
  }

  private spawnFromQueue(): void {
    const type = this.nextQueue.shift()
    if (type === undefined) {
      this.spawnPiece(this.bag.next())
      return
    }
    this.nextQueue.push(this.bag.next())
    this.spawnPiece(type)
  }

  private spawnPiece(type: PieceType): void {
    this.piece = type
    this.rotation = 0
    this.pieceX = PIECES[type].spawnX
    this.pieceY = HIDDEN_ROWS - 2
    this.fallTimer = 0
    this.lockTimer = 0
    this.lockResets = 0
    this.lastMoveWasRotation = false
    this.lastKickIndex = -1
    if (!this.canPlace(this.pieceX, this.pieceY, this.rotation)) {
      this.lose()
      return
    }
    this.events.onSpawn?.(this)
  }

  private lose(): void {
    if (this.lost) return
    this.lost = true
    this.piece = null
    this.events.onLost?.(this)
  }
}
