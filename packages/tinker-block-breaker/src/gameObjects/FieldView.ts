import Phaser from 'phaser'
import clamp from 'licia/clamp'
import remove from 'licia/remove'
import { s } from '../lib/scale'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { addSharpText } from '../ui/sharpText'
import {
  dropSkin,
  ensureBrickSkin,
  ensureFrameSkin,
  ensurePaddleSkin,
  type BrickSkin,
} from './skins'
import type { GameEngine } from '../game/GameEngine'
import type { Ball } from '../game/Ball'
import type { Brick } from '../game/Brick'
import type { Critter } from '../game/Critter'
import type { Guardian } from '../game/Guardian'
import {
  CATCHER_Y,
  FIELD_BOTTOM,
  FIELD_LEFT,
  FIELD_RIGHT,
  FIELD_TOP,
  POWER_UP_BAD,
  POWER_UP_LETTER,
  WALL,
  type PaddleMode,
} from '../game/constants'

const PADDLE_COLORS: Record<PaddleMode, number> = {
  normal: COLORS.accent,
  grow: COLORS.success,
  mini: COLORS.danger,
  twin: COLORS.brick[4],
  phantom: COLORS.brick[5],
  laser: COLORS.brick[2],
  attach: COLORS.accentAlt,
}

const TRAIL_LENGTH = 9
const BLASTER_TRAIL_LENGTH = 14
/** Steel violet of the rails, a shade below the panel colour. */
const FRAME_METAL = 0x4a3799
/** A single brick catches the light every few seconds, so it stays an event. */
const GLINT_INTERVAL = 3.5
const GLINT_DURATION = 0.5
/** The whole wall lights up brick by brick at a random gap in this range. */
const WALL_SWEEP_MIN = 11
const WALL_SWEEP_MAX = 21
/** How fast the wave crosses the wall, in design pixels per second. */
const WALL_SWEEP_SPEED = 520
/** How far the wave leans: vertical distance counts this much against horizontal. */
const WALL_SWEEP_SLOPE = 1
/** How long one brick takes to light up and clear when the wave reaches it. */
const WALL_FLASH = 0.6
/** How white a tile turns at the height of its flash. */
const FLASH_ALPHA = 0.95
/** Width of the bevel around a brick face, the same as in its skin. */
const FLASH_BEVEL = 4
/** How far the faint band runs ahead of the light, in tile diagonals. */
const FLASH_FEATHER = 0.25

function point(x: number, y: number): Phaser.Geom.Point {
  return new Phaser.Geom.Point(x, y)
}

/** A facet of a brick skin and the part of the flash it takes. */
interface FlashFacet {
  points: [number, number][]
  /** How white the facet turns once it is fully lit. */
  alpha: number
  /** The stretch of the flash over which it lights up, and clears. */
  rise: [number, number]
  fall: [number, number]
}

/** The three turns of a flash: bottom right edges, face, top left edges. */
const FIRST_TURN: [number, number] = [0, 0.2]
const SECOND_TURN: [number, number] = [0.16, 0.38]
const THIRD_TURN: [number, number] = [0.32, 0.52]
const FIRST_CLEAR: [number, number] = [0.56, 0.76]
const SECOND_CLEAR: [number, number] = [0.66, 0.88]
const THIRD_CLEAR: [number, number] = [0.78, 0.98]

/**
 * The facets of a brick skin in tile coordinates (u across the width, v down
 * the height, both 0 to 1). The light comes up the way a gem turns in it:
 * the edges at the bottom right first, then the face, then the edges at the
 * top left, and it leaves in the same order.
 */
function brickFacets(bevelU: number, bevelV: number): FlashFacet[] {
  const u0 = bevelU
  const u1 = 1 - bevelU
  const v0 = bevelV
  const v1 = 1 - bevelV
  return [
    {
      points: [
        [0, 1],
        [u0, v1],
        [u1, v1],
        [1, 1],
      ],
      alpha: 0.72,
      rise: FIRST_TURN,
      fall: FIRST_CLEAR,
    },
    {
      points: [
        [1, 0],
        [1, 1],
        [u1, v1],
        [u1, v0],
      ],
      alpha: 0.82,
      rise: FIRST_TURN,
      fall: FIRST_CLEAR,
    },
    {
      points: [
        [u1, v0],
        [u1, v1],
        [u0, v1],
      ],
      alpha: 0.85,
      rise: SECOND_TURN,
      fall: SECOND_CLEAR,
    },
    {
      points: [
        [u0, v0],
        [u1, v0],
        [u0, v1],
      ],
      alpha: 0.96,
      rise: SECOND_TURN,
      fall: SECOND_CLEAR,
    },
    {
      points: [
        [0, 0],
        [u0, v0],
        [u0, v1],
        [0, 1],
      ],
      alpha: 0.9,
      rise: THIRD_TURN,
      fall: THIRD_CLEAR,
    },
    {
      points: [
        [0, 0],
        [1, 0],
        [u1, v0],
        [u0, v0],
      ],
      alpha: 1,
      rise: THIRD_TURN,
      fall: THIRD_CLEAR,
    },
  ]
}

/** Cuts a polygon down to the side of the front that the light has reached. */
function clipByDiagonal(
  polygon: [number, number][],
  k: number,
  above: boolean,
): [number, number][] {
  const out: [number, number][] = []
  const side = (p: [number, number]) => p[0] + p[1] - k
  for (let i = 0; i < polygon.length; i++) {
    const cur = polygon[i]
    const prev = polygon[(i + polygon.length - 1) % polygon.length]
    const curSide = side(cur)
    const prevSide = side(prev)
    const curIn = above ? curSide >= 0 : curSide <= 0
    const prevIn = above ? prevSide >= 0 : prevSide <= 0
    if (curIn !== prevIn) {
      const t = prevSide / (prevSide - curSide)
      out.push([
        prev[0] + (cur[0] - prev[0]) * t,
        prev[1] + (cur[1] - prev[1]) * t,
      ])
    }
    if (curIn) out.push(cur)
  }
  return out
}

function starPoints(cx: number, cy: number, outer: number, inner: number) {
  const points: Phaser.Geom.Point[] = []
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5
    const radius = i % 2 === 0 ? outer : inner
    points.push(
      point(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius),
    )
  }
  return points
}

/**
 * The play field: walls, bricks, critters, the guardian, the paddles and the
 * balls. Everything is repainted every frame, because the balls move every
 * frame and the bricks change shape when they break.
 */
/** Field layers sit below the debris and the HUD, which stay at depth 0. */
const DEPTH_BACK = -6
/** The frame covers the well but stays under the bricks. */
const DEPTH_FRAME = -5.5
const DEPTH_BRICKS = -5
const DEPTH_FRONT = -4
const DEPTH_PADDLES = -3
const DEPTH_TOP = -2
/** A ghost paddle is cut off by a wall, so its width is rounded. */
const GHOST_WIDTH_STEP = 4
/** Paddle skins are cheap but not free, and a ghost can ask for many. */
const MAX_PADDLE_SKINS = 12

export class FieldView {
  private readonly back: Phaser.GameObjects.Graphics
  private readonly front: Phaser.GameObjects.Graphics
  private readonly top: Phaser.GameObjects.Graphics
  /** The walls, painted once as a texture. */
  private readonly frame: Phaser.GameObjects.Image
  private readonly frameKey: string
  /** One image per brick on the field, reused as bricks come and go. */
  private readonly brickImages: Phaser.GameObjects.Image[] = []
  private readonly brickKeys: string[] = []
  private readonly paddleImages: Phaser.GameObjects.Image[] = []
  private readonly paddleKeys: string[] = []
  /** Brick skins this view painted; there are only a dozen of them. */
  private readonly brickSkins: string[] = []
  /** Paddle skins this view painted, oldest first. */
  private readonly paddleSkins: string[] = []
  /** The letters on the falling power-ups, reused from frame to frame. */
  private readonly labels: Phaser.GameObjects.Text[] = []
  /** Recent positions of every ball, kept as flat x, y pairs. */
  private readonly trails = new Map<Ball, number[]>()
  /** Bricks keep a short flash after a hit, so the eye can follow it. */
  private readonly flashes = new Map<number, number>()
  /** Seconds since each brick that is catching the light started to. */
  private readonly glints = new Map<number, number>()
  private glintTimer = GLINT_INTERVAL
  /** Seconds into the sweep of the whole wall, or -1 while it is idle. */
  private wallSweep = -1
  /** The bottom right corner of the wall, where the wave starts. */
  private wallCorner = { x: FIELD_RIGHT, y: FIELD_BOTTOM }
  /** Seconds the running wave lasts, from its first brick to its last fade. */
  private wallSweepEnd = 0
  private wallTimer = 7
  /** The last frame's step, taken by render so a paused game stays still. */
  private step = 0
  private time = 0

  constructor(private readonly scene: Phaser.Scene) {
    this.back = scene.add.graphics().setDepth(DEPTH_BACK)
    this.front = scene.add.graphics().setDepth(DEPTH_FRONT)
    this.top = scene.add.graphics().setDepth(DEPTH_TOP)

    const width = FIELD_RIGHT - FIELD_LEFT + WALL * 2
    const height = FIELD_BOTTOM - (FIELD_TOP - WALL)
    this.frameKey = ensureFrameSkin(
      scene,
      width,
      height,
      WALL,
      FRAME_METAL,
      COLORS.accentAlt,
    )
    this.frame = scene.add
      .image(
        s(FIELD_LEFT - WALL + width / 2),
        s(FIELD_TOP - WALL + height / 2),
        this.frameKey,
      )
      .setDepth(DEPTH_FRAME)
  }

  flashBrick(brick: Brick): void {
    this.flashes.set(brick.id, 1)
  }

  update(dt: number): void {
    this.step = dt
    this.time += dt
    for (const [id, value] of this.flashes) {
      const next = value - dt * 5
      if (next <= 0) this.flashes.delete(id)
      else this.flashes.set(id, next)
    }
  }

  render(engine: GameEngine): void {
    const back = this.back
    const front = this.front
    const top = this.top
    back.clear()
    front.clear()
    top.clear()

    const dt = this.step
    this.step = 0
    this.updateSweeps(engine, dt)

    this.drawWell(back)
    this.drawCatcher(back, engine)
    this.drawBricks(front, engine)
    this.drawPowerUps(front, engine)
    for (const critter of engine.critters) this.drawCritter(front, critter)
    if (engine.guardian?.alive) this.drawGuardian(front, engine.guardian)
    this.drawShots(front, engine)
    this.drawPaddle(top, engine)
    this.drawBalls(top, engine)
  }

  destroy(): void {
    this.back.destroy()
    this.front.destroy()
    this.top.destroy()
    this.frame.destroy()
    dropSkin(this.scene, this.frameKey)
    for (const image of this.brickImages) image.destroy()
    for (const image of this.paddleImages) image.destroy()
    for (const label of this.labels) label.destroy()
    for (const key of this.brickSkins) dropSkin(this.scene, key)
    for (const key of this.paddleSkins) dropSkin(this.scene, key)
    this.brickImages.length = 0
    this.brickKeys.length = 0
    this.paddleImages.length = 0
    this.paddleKeys.length = 0
    this.brickSkins.length = 0
    this.paddleSkins.length = 0
    this.labels.length = 0
    this.trails.clear()
    this.flashes.clear()
    this.glints.clear()
  }

  /** A dark pane under the field, so the play area stands apart from the sky. */
  private drawWell(gfx: Phaser.GameObjects.Graphics): void {
    gfx.fillStyle(COLORS.well, 0.62)
    gfx.fillRect(
      s(FIELD_LEFT),
      s(FIELD_TOP - WALL),
      s(FIELD_RIGHT - FIELD_LEFT),
      s(FIELD_BOTTOM - FIELD_TOP + WALL),
    )
  }

  private drawCatcher(
    gfx: Phaser.GameObjects.Graphics,
    engine: GameEngine,
  ): void {
    if (engine.catcher <= 0) return

    const y = s(CATCHER_Y)
    const width = s(FIELD_RIGHT - FIELD_LEFT)
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 8)

    gfx.fillStyle(COLORS.success, 0.2 * pulse)
    gfx.fillRect(s(FIELD_LEFT), y - s(5), width, s(10))
    gfx.fillStyle(COLORS.success, 0.95)
    gfx.fillRect(s(FIELD_LEFT), y - s(1), width, s(2))

    for (let i = 0; i < engine.catcher; i++) {
      gfx.fillCircle(s(FIELD_LEFT + 14 + i * 13), y - s(10), s(3))
    }
  }

  /** Now and then a brick catches the light, and less often the whole wall does. */
  private updateSweeps(engine: GameEngine, dt: number): void {
    this.glintTimer -= dt
    if (this.glintTimer <= 0) {
      this.glintTimer = GLINT_INTERVAL * (0.6 + Math.random() * 0.8)
      this.startGlint(engine)
    }
    for (const [id, elapsed] of this.glints) {
      const next = elapsed + dt
      if (next >= GLINT_DURATION) this.glints.delete(id)
      else this.glints.set(id, next)
    }

    if (this.wallSweep >= 0) {
      this.wallSweep += dt
      if (this.wallSweep >= this.wallSweepEnd) this.wallSweep = -1
      return
    }
    this.wallTimer -= dt
    if (this.wallTimer <= 0) {
      this.wallTimer =
        WALL_SWEEP_MIN + Math.random() * (WALL_SWEEP_MAX - WALL_SWEEP_MIN)
      this.startWallSweep(engine)
    }
  }

  /**
   * The wave starts in the bottom right corner of the wall and runs to the
   * top left, so the whole wall lights up as one movement.
   */
  private startWallSweep(engine: GameEngine): void {
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (const brick of engine.bricks.bricks) {
      if (brick.dormant > 0 || brick.fading) continue
      left = Math.min(left, brick.x)
      right = Math.max(right, brick.x)
      top = Math.min(top, brick.y)
      bottom = Math.max(bottom, brick.y)
    }
    if (right < left) return

    this.wallCorner = { x: right, y: bottom }
    this.wallSweepEnd =
      (right - left + (bottom - top) * WALL_SWEEP_SLOPE) / WALL_SWEEP_SPEED +
      WALL_FLASH
    this.wallSweep = 0
  }

  private startGlint(engine: GameEngine): void {
    const bricks = engine.bricks.bricks
    if (bricks.length === 0) return
    const brick = bricks[Math.floor(Math.random() * bricks.length)]
    if (brick.dormant > 0 || brick.fading) return
    this.glints.set(brick.id, 0)
  }

  /** The light a brick catches: its own glint or the wave crossing the wall. */
  private drawSweep(
    gfx: Phaser.GameObjects.Graphics,
    brick: Brick,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    const glint = this.glints.get(brick.id)
    if (glint !== undefined) {
      this.drawFlash(gfx, x, y, width, height, glint / GLINT_DURATION)
    }
    if (this.wallSweep < 0) return

    // The front leaves the bottom right corner of the wall and runs to the
    // top left, so the whole wall lights up as one movement.
    const delay =
      (this.wallCorner.x -
        brick.x +
        (this.wallCorner.y - brick.y) * WALL_SWEEP_SLOPE) /
      WALL_SWEEP_SPEED
    const ratio = (this.wallSweep - delay) / WALL_FLASH
    if (ratio > 0 && ratio < 1) {
      this.drawFlash(gfx, x, y, width, height, ratio)
    }
  }

  /**
   * The flash of a tile, which comes up the way a gem turns in the light:
   * the edges at the bottom right, then the face, then the edges at the top
   * left, each with a soft edge, and it leaves in the same order.
   */
  private drawFlash(
    gfx: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    width: number,
    height: number,
    ratio: number,
  ): void {
    if (ratio <= 0 || ratio >= 1) return

    // A pixel inside the tile keeps the light clear of its rounded corners.
    const left = x + s(1)
    const top = y + s(1)
    const w = width - s(2)
    const h = height - s(2)
    const at = ([u, v]: [number, number]) => point(left + u * w, top + v * h)

    // A faint halo round the tile while it is lit, so it glows instead of
    // looking like a white sticker.
    const glow = clamp(Math.min(ratio, 1 - ratio) / 0.3, 0, 1)
    if (glow > 0) {
      gfx.fillStyle(0xffffff, 0.1 * glow)
      gfx.fillRoundedRect(x - s(3), y - s(3), width + s(6), height + s(6), s(5))
      gfx.fillStyle(0xffffff, 0.14 * glow)
      gfx.fillRoundedRect(
        x - s(1.5),
        y - s(1.5),
        width + s(3),
        height + s(3),
        s(4),
      )
    }

    const bevel = s(FLASH_BEVEL)
    for (const facet of brickFacets(bevel / w, bevel / h)) {
      if (ratio <= facet.rise[0] || ratio >= facet.fall[1]) continue

      const alpha = facet.alpha * FLASH_ALPHA
      if (ratio < facet.rise[1]) {
        // The light comes in over the facet from its bottom right, with a
        // faint band running ahead of it, so there is no hard edge.
        const p = (ratio - facet.rise[0]) / (facet.rise[1] - facet.rise[0])
        const front = 2 - 2 * p
        const soft = clipByDiagonal(facet.points, front - FLASH_FEATHER, true)
        if (soft.length >= 3) {
          gfx.fillStyle(0xffffff, alpha * 0.35 * (0.5 + 0.5 * p))
          gfx.fillPoints(soft.map(at), true)
        }
        const core = clipByDiagonal(facet.points, front, true)
        if (core.length >= 3) {
          gfx.fillStyle(0xffffff, alpha * (0.5 + 0.5 * p))
          gfx.fillPoints(core.map(at), true)
        }
      } else if (ratio <= facet.fall[0]) {
        gfx.fillStyle(0xffffff, alpha)
        gfx.fillPoints(facet.points.map(at), true)
      } else {
        // It leaves the same way, the bottom right of the facet first.
        const q = (ratio - facet.fall[0]) / (facet.fall[1] - facet.fall[0])
        const front = 2 - 2 * q
        const soft = clipByDiagonal(facet.points, front + FLASH_FEATHER, false)
        if (soft.length >= 3) {
          gfx.fillStyle(0xffffff, alpha * 0.35 * (1 - 0.5 * q))
          gfx.fillPoints(soft.map(at), true)
        }
        const core = clipByDiagonal(facet.points, front, false)
        if (core.length >= 3) {
          gfx.fillStyle(0xffffff, alpha * (1 - 0.5 * q))
          gfx.fillPoints(core.map(at), true)
        }
      }
    }

    // The gem throws a soft highlight once every facet is lit.
    const peak = 1 - Math.abs(ratio - 0.54) / 0.12
    if (peak > 0) {
      const cx = left + bevel + s(2)
      const cy = top + bevel + s(1)
      gfx.fillStyle(0xffffff, 0.22 * peak)
      gfx.fillCircle(cx, cy, s(8))
      gfx.fillStyle(0xffffff, 0.45 * peak)
      gfx.fillCircle(cx, cy, s(4.5))
      gfx.fillStyle(0xffffff, 0.85 * peak)
      gfx.fillCircle(cx, cy, s(2))
    }
  }

  /** The colour a brick is drawn in, which its debris keeps. */
  brickColor(brick: Brick): number {
    switch (brick.kind) {
      case 'tough':
        return brick.hp < 2 ? COLORS.toughCracked : COLORS.tough
      case 'solid':
        return COLORS.solid
      case 'phantom':
        return COLORS.phantom
      case 'bomb':
        return COLORS.bomb
      case 'plague':
        return COLORS.plague
      case 'secret':
        return COLORS.secret
      case 'gold':
        return COLORS.gold
      default:
        return COLORS.brick[brick.color % COLORS.brick.length]
    }
  }

  private drawBricks(
    gfx: Phaser.GameObjects.Graphics,
    engine: GameEngine,
  ): void {
    let used = 0

    for (const brick of engine.bricks.bricks) {
      if (brick.dormant > 0) continue

      const index = used++
      const image = this.brickImage(index)
      const key = this.brickSkin(brick)
      if (this.brickKeys[index] !== key) {
        image.setTexture(key)
        this.brickKeys[index] = key
      }
      image.setPosition(s(brick.x), s(brick.y))

      if (brick.fading) {
        // A broken brick shrinks away instead of vanishing, so the player sees
        // what it was worth.
        const ratio = Math.max(0, 1 - brick.fade / 0.28)
        image.setScale(ratio).setAlpha(ratio)
        continue
      }

      image.setScale(1).setAlpha(1)

      const x = s(brick.x - brick.w / 2)
      const y = s(brick.y - brick.h / 2)
      const width = s(brick.w)
      const height = s(brick.h)
      this.drawBrickMark(gfx, brick, x, y, width, height)

      const flash = this.flashes.get(brick.id)
      if (flash) {
        gfx.fillStyle(0xffffff, flash * 0.65)
        gfx.fillRoundedRect(x, y, width, height, s(3))
      }

      this.drawSweep(gfx, brick, x, y, width, height)
    }

    for (let i = used; i < this.brickImages.length; i++) {
      this.brickImages[i].setVisible(false)
    }
  }

  private brickImage(index: number): Phaser.GameObjects.Image {
    const existing = this.brickImages[index]
    if (existing) {
      existing.setVisible(true)
      return existing
    }

    const image = this.scene.add.image(0, 0, '__DEFAULT').setDepth(DEPTH_BRICKS)
    this.brickImages.push(image)
    return image
  }

  /** The painted skin a brick wears, made the first time it is needed. */
  private brickSkin(brick: Brick): string {
    switch (brick.kind) {
      case 'tough':
        return brick.hp < 2
          ? this.paintBrick('toughCracked', COLORS.toughCracked, {
              shine: 0.85,
              brushed: true,
            })
          : this.paintBrick('tough', COLORS.tough, {
              shine: 1.2,
              brushed: true,
            })
      case 'solid':
        return this.paintBrick('solid', COLORS.solid, {
          shine: 0.8,
          brushed: true,
        })
      case 'phantom':
        return this.paintBrick('phantom', COLORS.phantom, {
          shine: 0.7,
          alpha: 0.72,
        })
      case 'bomb':
        return this.paintBrick('bomb', COLORS.bomb, { shine: 1.1 })
      case 'plague':
        return this.paintBrick('plague', COLORS.plague, { shine: 0.9 })
      case 'secret':
        return this.paintBrick('secret', COLORS.secret, {
          shine: 1.3,
          brushed: true,
        })
      case 'gold':
        return this.paintBrick('gold', COLORS.gold, {
          shine: 1.3,
          brushed: true,
        })
      default: {
        const index = brick.color % COLORS.brick.length
        return this.paintBrick('n' + index, COLORS.brick[index], { shine: 1 })
      }
    }
  }

  private paintBrick(variant: string, base: number, skin: BrickSkin): string {
    const key = ensureBrickSkin(this.scene, variant, base, skin)
    if (!this.brickSkins.includes(key)) this.brickSkins.push(key)
    return key
  }

  /** Every special brick wears a mark, so its behaviour is readable. */
  private drawBrickMark(
    gfx: Phaser.GameObjects.Graphics,
    brick: Brick,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    const cx = x + width / 2
    const cy = y + height / 2

    switch (brick.kind) {
      case 'tough':
        if (brick.hp < 2) {
          gfx.lineStyle(Math.max(1, s(1.5)), COLORS.panelDark, 0.9)
          gfx.beginPath()
          gfx.moveTo(cx - width * 0.26, y + s(3))
          gfx.lineTo(cx - width * 0.06, cy)
          gfx.lineTo(cx + width * 0.1, cy - s(3))
          gfx.lineTo(cx + width * 0.26, y + height - s(3))
          gfx.strokePath()
        }
        break
      case 'solid':
        gfx.lineStyle(Math.max(1.5, s(2.5)), 0x0b3a2e, 0.95)
        gfx.lineBetween(cx - s(9), cy - s(5), cx + s(9), cy + s(5))
        gfx.lineBetween(cx - s(9), cy + s(5), cx + s(9), cy - s(5))
        break
      case 'phantom':
        gfx.lineStyle(Math.max(1, s(1.5)), 0xffffff, 0.75)
        gfx.strokePoints(
          [
            point(cx, cy - s(6)),
            point(cx + s(9), cy),
            point(cx, cy + s(6)),
            point(cx - s(9), cy),
          ],
          true,
        )
        break
      case 'bomb': {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 6 + brick.id)
        gfx.fillStyle(COLORS.highlight, 0.6 + pulse * 0.4)
        gfx.fillCircle(cx, cy, s(3.5 + pulse * 1.5))
        gfx.lineStyle(Math.max(1, s(1.5)), 0xffffff, 0.4 + pulse * 0.5)
        gfx.strokeCircle(cx, cy, s(7 + pulse * 2))
        break
      }
      case 'plague':
        gfx.fillStyle(COLORS.plagueSpore, 0.95)
        gfx.fillCircle(cx - s(9), cy + s(1), s(2.5))
        gfx.fillCircle(cx + s(9), cy - s(1), s(2.5))
        gfx.fillCircle(cx, cy, s(3))
        break
      case 'secret': {
        // The star blinks faster as its time runs out.
        const blink = brick.ttl < 4 ? 0.55 + 0.45 * Math.sin(this.time * 14) : 1
        gfx.fillStyle(0xffffff, blink)
        gfx.fillPoints(starPoints(cx, cy, s(7.5), s(3.2)), true)
        break
      }
      case 'gold': {
        const sweep =
          ((this.time * 0.6 + brick.col * 0.13 + brick.row * 0.07) % 1.6) - 0.3
        const sx = x + width * sweep
        gfx.fillStyle(0xffffff, 0.45)
        gfx.fillPoints(
          [
            point(sx, y + s(2)),
            point(sx + s(6), y + s(2)),
            point(sx + s(2), y + height - s(2)),
            point(sx - s(4), y + height - s(2)),
          ],
          true,
        )
        break
      }
      default:
        break
    }
  }

  private drawPowerUps(
    gfx: Phaser.GameObjects.Graphics,
    engine: GameEngine,
  ): void {
    const list = engine.powerUps

    for (let i = 0; i < list.length; i++) {
      const powerUp = list[i]
      const cx = s(powerUp.x + powerUp.w / 2)
      const cy = s(powerUp.y + powerUp.h / 2)
      const color = POWER_UP_BAD[powerUp.kind]
        ? COLORS.danger
        : COLORS.accentAlt
      const width = s(powerUp.w + 6)
      const height = s(powerUp.h - 4)

      gfx.fillStyle(color, 0.25)
      gfx.fillRoundedRect(
        cx - width / 2 - s(3),
        cy - height / 2 - s(3),
        width + s(6),
        height + s(6),
        height / 2 + s(3),
      )
      gfx.fillStyle(COLORS.panelDark, 1)
      gfx.fillRoundedRect(
        cx - width / 2,
        cy - height / 2,
        width,
        height,
        height / 2,
      )
      gfx.lineStyle(Math.max(1, s(1.5)), color, 1)
      gfx.strokeRoundedRect(
        cx - width / 2,
        cy - height / 2,
        width,
        height,
        height / 2,
      )

      const label = this.labelAt(i)
      label.setText(POWER_UP_LETTER[powerUp.kind])
      label.setPosition(cx, cy)
      label.setVisible(true)
    }

    for (let i = list.length; i < this.labels.length; i++) {
      this.labels[i].setVisible(false)
    }
  }

  private labelAt(index: number): Phaser.GameObjects.Text {
    const existing = this.labels[index]
    if (existing) return existing

    const label = addSharpText(this.scene, 0, 0, '', 12, {
      color: TEXT_COLORS.text,
      fontStyle: 'bold',
    })
      .setOrigin(0.5)
      .setVisible(false)
    this.labels.push(label)
    return label
  }

  private drawCritter(
    gfx: Phaser.GameObjects.Graphics,
    critter: Critter,
  ): void {
    const x = s(critter.x)
    const y = s(critter.y)
    const radius = s(critter.radius)

    switch (critter.kind) {
      case 'drifter': {
        const color = Phaser.Display.Color.HSLToColor(
          (critter.age * 0.35) % 1,
          1,
          0.62,
        ).color
        gfx.fillStyle(color, 0.25)
        gfx.fillCircle(x, y, radius * 1.6)
        gfx.fillStyle(color, 1)
        gfx.fillCircle(x, y, radius * 0.8)
        gfx.fillStyle(0xffffff, 0.8)
        gfx.fillCircle(x - radius * 0.25, y - radius * 0.25, radius * 0.24)
        break
      }
      case 'darter': {
        gfx.fillStyle(0x8a8fa8, 1)
        gfx.fillCircle(x, y, radius * 0.7)
        gfx.fillStyle(0xffffff, 0.3)
        gfx.fillCircle(x - radius * 0.2, y - radius * 0.25, radius * 0.22)
        const spin = critter.age * (critter.resting ? 2 : 9)
        for (let i = 0; i < 3; i++) {
          const angle = spin + (i * Math.PI * 2) / 3
          gfx.fillStyle(COLORS.danger, 1)
          gfx.fillCircle(
            x + Math.cos(angle) * radius,
            y + Math.sin(angle) * radius,
            radius * 0.3,
          )
        }
        break
      }
      case 'breaker': {
        gfx.lineStyle(Math.max(1, s(1.5)), COLORS.brick[4], 0.45)
        gfx.strokeCircle(x, y, radius)
        gfx.fillStyle(COLORS.brick[4], 1)
        gfx.fillCircle(x, y, radius * 0.42)
        for (let i = 0; i < 3; i++) {
          const angle = critter.age * 3 + (i * Math.PI * 2) / 3
          gfx.fillCircle(
            x + Math.cos(angle) * radius,
            y + Math.sin(angle) * radius,
            radius * 0.22,
          )
        }
        break
      }
      case 'exploder': {
        const pulse = 0.5 + 0.5 * Math.sin(critter.age * 5)
        gfx.fillStyle(COLORS.brick[3], 1)
        gfx.fillCircle(x, y, radius * (0.5 + pulse * 0.12))
        gfx.lineStyle(Math.max(1, s(1.5)), COLORS.brick[3], 0.9)
        gfx.strokeCircle(x, y, radius * 0.85)
        gfx.strokeCircle(x, y, radius * 1.15)
        break
      }
      case 'bricklayer': {
        gfx.fillStyle(COLORS.brick[5], 1)
        gfx.fillPoints(
          [
            point(x, y - radius),
            point(x + radius, y),
            point(x, y + radius),
            point(x - radius, y),
          ],
          true,
        )
        gfx.fillStyle(0xffffff, 0.3)
        gfx.fillPoints(
          [point(x, y - radius), point(x + radius, y), point(x, y)],
          true,
        )
        break
      }
    }
  }

  private drawGuardian(
    gfx: Phaser.GameObjects.Graphics,
    guardian: Guardian,
  ): void {
    const x = s(guardian.x - guardian.w / 2)
    const y = s(guardian.y - guardian.h / 2)
    const width = s(guardian.w)
    const height = s(guardian.h)
    const cx = s(guardian.x)
    const cy = s(guardian.y)
    const color = COLORS.brick[(guardian.tier - 1) % COLORS.brick.length]
    const hurt = 1 - guardian.hp / guardian.maxHp
    const pulse = 0.5 + 0.5 * Math.sin(guardian.age * 5)

    gfx.fillStyle(color, 0.18)
    gfx.fillRoundedRect(
      x - s(8),
      y - s(8),
      width + s(16),
      height + s(16),
      s(22),
    )
    gfx.fillStyle(COLORS.panelDark, 1)
    gfx.fillRoundedRect(x, y, width, height, s(16))
    gfx.fillStyle(color, 0.3 + hurt * 0.25)
    gfx.fillRoundedRect(
      x + s(6),
      y + s(6),
      width - s(12),
      height - s(12),
      s(11),
    )
    gfx.lineStyle(Math.max(2, s(3)), color, 1)
    gfx.strokeRoundedRect(x, y, width, height, s(16))

    // The eyes narrow as the guardian takes damage.
    const eyeHeight = s(9 - hurt * 5)
    gfx.fillStyle(0xffffff, 0.95)
    gfx.fillRoundedRect(cx - s(50), cy - s(16), s(28), eyeHeight, s(3))
    gfx.fillRoundedRect(cx + s(22), cy - s(16), s(28), eyeHeight, s(3))

    gfx.fillStyle(0xffffff, 0.75 + pulse * 0.25)
    gfx.fillCircle(cx, cy + s(8), s(8 + pulse * 3))
    gfx.fillStyle(color, 1)
    gfx.fillCircle(cx, cy + s(8), s(4.5))

    if (guardian.flash > 0) {
      gfx.fillStyle(0xffffff, guardian.flash * 0.6)
      gfx.fillRoundedRect(x, y, width, height, s(16))
    }
  }

  private drawShots(
    gfx: Phaser.GameObjects.Graphics,
    engine: GameEngine,
  ): void {
    for (const laser of engine.lasers) {
      const x = s(laser.x)
      const y = s(laser.y)
      gfx.fillStyle(COLORS.accentAlt, 0.3)
      gfx.fillRect(x - s(3), y - s(8), s(6), s(20))
      gfx.fillStyle(0xffffff, 1)
      gfx.fillRect(x - s(1), y - s(8), s(2), s(16))
    }

    for (const shot of engine.projectiles) {
      const x = s(shot.x)
      const y = s(shot.y)
      const radius = s(shot.radius)
      gfx.fillStyle(COLORS.danger, 0.25)
      gfx.fillCircle(x, y - s(8), radius * 1.3)
      gfx.fillStyle(COLORS.danger, 1)
      gfx.fillPoints(
        [
          point(x, y - radius * 1.5),
          point(x + radius, y),
          point(x, y + radius * 1.5),
          point(x - radius, y),
        ],
        true,
      )
      gfx.fillStyle(0xffffff, 0.8)
      gfx.fillCircle(x, y, radius * 0.35)
    }
  }

  private drawPaddle(
    gfx: Phaser.GameObjects.Graphics,
    engine: GameEngine,
  ): void {
    const paddle = engine.paddle
    const color =
      paddle.shattered > 0 ? COLORS.danger : PADDLE_COLORS[paddle.mode]
    const y = s(paddle.top)
    const height = s(paddle.h)

    let used = 0
    for (const segment of paddle.segments) {
      const index = used++
      const width = segment.right - segment.left
      const key = this.paddleSkin(
        color,
        segment.ghost
          ? Math.max(
              16,
              Math.round(width / GHOST_WIDTH_STEP) * GHOST_WIDTH_STEP,
            )
          : width,
      )
      const image = this.paddleImage(index)
      if (this.paddleKeys[index] !== key) {
        image.setTexture(key)
        this.paddleKeys[index] = key
      }
      image.setPosition(s((segment.left + segment.right) / 2), s(paddle.y))
      image.setAlpha(segment.ghost ? 0.45 : 1)
    }

    for (let i = used; i < this.paddleImages.length; i++) {
      this.paddleImages[i].setVisible(false)
    }

    if (paddle.shattered > 0) return

    if (paddle.mode === 'laser') {
      for (const side of [-1, 1]) {
        const tip = s(paddle.x + side * (paddle.w / 2 - 6))
        gfx.fillStyle(COLORS.brick[2], 1)
        gfx.fillRect(tip - s(3), y - s(7), s(6), s(8))
      }
    } else if (paddle.mode === 'attach') {
      gfx.fillStyle(COLORS.accentAlt, 1)
      gfx.fillCircle(s(paddle.left + 8), y + height / 2, s(4))
      gfx.fillCircle(s(paddle.right - 8), y + height / 2, s(4))
    }
  }

  private paddleImage(index: number): Phaser.GameObjects.Image {
    const existing = this.paddleImages[index]
    if (existing) {
      existing.setVisible(true)
      return existing
    }

    const image = this.scene.add
      .image(0, 0, '__DEFAULT')
      .setDepth(DEPTH_PADDLES)
    this.paddleImages.push(image)
    return image
  }

  /**
   * The painted skin of a paddle piece. A ghost paddle is clipped by the
   * walls, so its width changes while it slides along one; rounding keeps
   * the number of skins small, and the oldest is freed when there are too
   * many.
   */
  private paddleSkin(color: number, width: number): string {
    const key = ensurePaddleSkin(this.scene, color, width)
    remove(this.paddleSkins, (skin) => skin === key)
    this.paddleSkins.push(key)

    while (this.paddleSkins.length > MAX_PADDLE_SKINS) {
      const stale = this.paddleSkins.shift()
      if (!stale) break
      dropSkin(this.scene, stale)
      // An image still points at the freed texture, so it has to be given
      // the skin again even if the same key is asked for later.
      for (let i = 0; i < this.paddleKeys.length; i++) {
        if (this.paddleKeys[i] === stale) this.paddleKeys[i] = ''
      }
    }
    return key
  }

  private drawBalls(
    gfx: Phaser.GameObjects.Graphics,
    engine: GameEngine,
  ): void {
    for (const ball of engine.balls) {
      let trail = this.trails.get(ball)
      if (!trail) {
        trail = []
        this.trails.set(ball, trail)
      }
      trail.push(ball.x, ball.y)
      const limit = ball.blaster ? BLASTER_TRAIL_LENGTH : TRAIL_LENGTH
      while (trail.length > limit * 2) trail.splice(0, 2)

      const color = ball.mini
        ? COLORS.ballMini
        : ball.blaster
          ? COLORS.ballBlaster
          : COLORS.ball

      const count = trail.length / 2
      for (let i = 0; i < count - 1; i++) {
        const ratio = (i + 1) / count
        gfx.fillStyle(color, ratio * (ball.blaster ? 0.5 : 0.22))
        gfx.fillCircle(
          s(trail[i * 2]),
          s(trail[i * 2 + 1]),
          s(ball.radius) * ratio,
        )
      }

      const x = s(ball.x)
      const y = s(ball.y)
      const radius = s(ball.radius)
      gfx.fillStyle(color, 0.25)
      gfx.fillCircle(x, y, radius * 1.9)
      gfx.fillStyle(color, 1)
      gfx.fillCircle(x, y, radius)
      gfx.fillStyle(0xffffff, 0.9)
      gfx.fillCircle(x - radius * 0.3, y - radius * 0.3, radius * 0.34)
    }

    for (const ball of this.trails.keys()) {
      if (!engine.balls.includes(ball)) this.trails.delete(ball)
    }
  }
}
