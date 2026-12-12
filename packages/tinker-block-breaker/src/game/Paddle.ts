import clamp from 'licia/clamp'
import {
  FIELD_LEFT,
  FIELD_RIGHT,
  PADDLE_H,
  PADDLE_W,
  PADDLE_Y,
  type PaddleMode,
} from './constants'

export interface PaddleSegment {
  left: number
  right: number
  /** The trailing copy made by the phantom power-up. */
  ghost: boolean
}

/** Width of the solid piece in each mode, as a share of the normal paddle. */
const MODE_WIDTH: Record<PaddleMode, number> = {
  normal: 1,
  grow: 2,
  mini: 0.5,
  twin: 0.6,
  phantom: 1,
  laser: 1,
  attach: 1,
}

/** The hole between the two halves of a twin paddle, as a share of the width. */
const TWIN_GAP = 0.4
/** How quickly the phantom copy catches up with the real paddle. */
const GHOST_RATE = 3

export class Paddle {
  x = (FIELD_LEFT + FIELD_RIGHT) / 2
  readonly y = PADDLE_Y
  readonly h = PADDLE_H
  mode: PaddleMode = 'normal'
  /** Seconds left of the shrunken state a guardian shot causes. */
  shattered = 0
  ghostX = this.x

  get top(): number {
    return this.y - this.h / 2
  }

  get bottom(): number {
    return this.y + this.h / 2
  }

  get left(): number {
    return this.x - this.w / 2
  }

  get right(): number {
    return this.x + this.w / 2
  }

  /** Width of one solid piece. */
  get w(): number {
    const mode = this.shattered > 0 ? 'mini' : this.mode
    return PADDLE_W * MODE_WIDTH[mode]
  }

  /** Half of the whole footprint, which is what the walls clamp. */
  get half(): number {
    if (this.shattered <= 0 && this.mode === 'twin') {
      return (TWIN_GAP * PADDLE_W) / 2 + this.w
    }
    return this.w / 2
  }

  get segments(): PaddleSegment[] {
    const half = this.w / 2
    const segments: PaddleSegment[] = [
      { left: this.x - half, right: this.x + half, ghost: false },
    ]

    if (this.shattered > 0) return segments

    if (this.mode === 'twin') {
      const gap = (TWIN_GAP * PADDLE_W) / 2
      return [
        { left: this.x - gap - this.w, right: this.x - gap, ghost: false },
        { left: this.x + gap, right: this.x + gap + this.w, ghost: false },
      ]
    }

    if (this.mode === 'phantom') {
      const left = Math.max(FIELD_LEFT, this.ghostX - half)
      const right = Math.min(FIELD_RIGHT, this.ghostX + half)
      if (right - left > 8) segments.push({ left, right, ghost: true })
    }

    return segments
  }

  moveTo(target: number): void {
    const min = FIELD_LEFT + this.half
    const max = FIELD_RIGHT - this.half
    this.x = clamp(target, min, max)
  }

  moveBy(delta: number): void {
    this.moveTo(this.x + delta)
  }

  update(dt: number): void {
    if (this.shattered > 0) this.shattered = Math.max(0, this.shattered - dt)
    this.moveTo(this.x)
    this.ghostX += (this.x - this.ghostX) * (1 - Math.exp(-dt * GHOST_RATE))
  }

  /** How far the ball landed from the middle of a piece, from -1 to 1. */
  offsetOf(ballX: number, segment: PaddleSegment): number {
    const half = (segment.right - segment.left) / 2
    if (half === 0) return 0
    const offset = (ballX - (segment.left + segment.right) / 2) / half
    return clamp(offset, -1, 1)
  }
}
