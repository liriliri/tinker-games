import clamp from 'licia/clamp'
import { BrickField, type Brick } from './Brick'
import { Paddle } from './Paddle'
import { createPowerUp, randomPowerUpKind, type PowerUp } from './PowerUp'
import { createCritter, stepCritter, type Critter } from './Critter'
import {
  createGuardian,
  stepGuardian,
  type Guardian,
  type Projectile,
} from './Guardian'
import { createBall, createMiniBall, type Ball } from './Ball'
import { levelAt, secretLevelAt, type LevelDef } from './levels'
import {
  BALL_RADIUS,
  BASE_BALL_SPEED,
  BALL_SPEED_FACTOR,
  BLASTER_DURATION,
  CATCHER_SAVES,
  CATCHER_Y,
  EXTRA_LIFE_STEP,
  FAST_FACTOR,
  FIELD_BOTTOM,
  FIELD_LEFT,
  FIELD_RIGHT,
  FIELD_TOP,
  LASER_COOLDOWN,
  LASER_SPEED,
  LEVEL_COUNT,
  MAX_BALLS,
  MAX_MULTIPLIER,
  MINI_BALL_LIFE,
  MULTIPLIER_DURATION,
  POWER_UP_FALL_SPEED,
  POWER_UP_SIZE,
  SCORE,
  SHATTER_DURATION,
  SLOW_FACTOR,
  START_LIVES,
  brickScore,
  type CritterKind,
  type PowerUpKind,
} from './constants'

/** How far the paddle may knock the ball off the vertical, in radians. */
const MAX_DEFLECT = 1.05
/** The ball keeps at least this share of its speed on the vertical axis. */
const MIN_VERTICAL = 0.2
/** Seconds without anything being hit before the balls get a nudge. */
const STALL_LIMIT = 9
const CRITTER_SPAWN_DELAY = 2.5
/** A guardian drops a power-up after every few hits. */
const GUARDIAN_HIT_DROP = 3
const PROJECTILE_SPEED = 230
const MAX_GUARDIAN_CRITTERS = 2
const EXPLODER_REACH = 78
const CLEAR_DELAY = 2
const SECRET_DELAY = 0.9

export type BonusKey =
  'survivor' | 'completion' | 'oneMinute' | 'twoMinute' | 'guardian'

export interface LevelBonus {
  key: BonusKey
  points: number
}

export interface LevelSummary {
  level: number
  secret: boolean
  bonuses: LevelBonus[]
}

export interface EngineEvents {
  onBrickHit?: (brick: Brick) => void
  onBrickBreak?: (brick: Brick) => void
  onExplosion?: (x: number, y: number) => void
  onWallHit?: () => void
  onPaddleHit?: (x: number) => void
  onLaunch?: () => void
  onPowerUpCaught?: (kind: PowerUpKind, x: number, y: number) => void
  onLifeLost?: () => void
  onExtraLife?: () => void
  onLevelClear?: (summary: LevelSummary) => void
  onSecretEnter?: () => void
  onCritterKilled?: (critter: Critter) => void
  onLaserFired?: () => void
  onCatcherSave?: (x: number) => void
  onGuardianHit?: (guardian: Guardian) => void
  onGuardianDefeated?: (guardian: Guardian) => void
  onPaddleShatter?: () => void
  onGameOver?: (won: boolean) => void
}

export interface EngineOptions {
  random?: () => number
  events?: EngineEvents
  level?: number
  score?: number
}

export class GameEngine {
  readonly paddle = new Paddle()
  readonly balls: Ball[] = []
  readonly powerUps: PowerUp[] = []
  readonly critters: Critter[] = []
  readonly lasers: { x: number; y: number }[] = []
  readonly projectiles: Projectile[] = []
  guardian: Guardian | null = null
  bricks: BrickField = BrickField.fromCells([])

  score = 0
  lives = START_LIVES
  level = 1
  /** True while the bonus stage behind a star brick is being played. */
  secret = false
  /** True while the stage is cleared and the next one is being prepared. */
  clearing = false
  over = false
  won = false
  /** Seconds left of the burning balls. */
  blaster = 0
  /** Balls the catcher field can still save. */
  catcher = 0
  speedMod = 1
  /** Every stacked score multiplier with the seconds it has left. */
  readonly multipliers: { value: number; time: number }[] = []
  levelTime = 0

  private def: LevelDef = levelAt(1)
  private random: () => number
  private events: EngineEvents
  private clock = 0
  private clearTimer = 0
  private laserCooldown = 0
  private nextExtraLife = EXTRA_LIFE_STEP
  private critterQueue: CritterKind[] = []
  private critterTimer = 0
  private guardianHits = 0
  private pendingSecret = false
  private lifeLost = false
  /** Time since a brick, a critter or the guardian was last hit. */
  private stallTimer = 0

  constructor(options: EngineOptions = {}) {
    this.random = options.random ?? Math.random
    this.events = options.events ?? {}
    this.score = options.score ?? 0
    this.loadLevel(options.level ?? 1)
  }

  /** Sum of the stacked multipliers, capped the way the classic capped it. */
  get multiplier(): number {
    let total = 1
    for (const stack of this.multipliers) total += stack.value
    return Math.min(total, MAX_MULTIPLIER)
  }

  /** Seconds left on the stack that expires last. */
  get multiplierTime(): number {
    let time = 0
    for (const stack of this.multipliers) time = Math.max(time, stack.time)
    return time
  }

  loadLevel(level: number, secret = false): void {
    this.level = level
    this.secret = secret
    this.def = secret ? secretLevelAt(level) : levelAt(level)
    this.bricks = BrickField.fromCells(this.def.rows, this.def.secret)
    this.guardian =
      this.def.guardianTier > 0 ? createGuardian(this.def.guardianTier) : null

    this.balls.length = 0
    this.powerUps.length = 0
    this.critters.length = 0
    this.lasers.length = 0
    this.projectiles.length = 0
    this.multipliers.length = 0

    this.paddle.mode = 'normal'
    this.paddle.shattered = 0
    this.blaster = 0
    this.catcher = 0
    this.speedMod = 1
    this.clearing = false
    this.pendingSecret = false
    this.lifeLost = false
    this.levelTime = 0
    this.stallTimer = 0
    this.guardianHits = 0
    this.critterQueue = this.def.critters.slice()
    this.critterTimer = CRITTER_SPAWN_DELAY
    this.serveBall()
  }

  update(dt: number): void {
    if (this.over) return

    this.clock += dt
    this.paddle.update(dt)
    this.updateTimers(dt)
    this.bricks.update(dt)

    if (this.clearing) {
      this.clearTimer -= dt
      if (this.clearTimer <= 0) this.advance()
      return
    }

    this.levelTime += dt
    this.updateBalls(dt)
    this.updateLasers(dt)
    this.updatePowerUps(dt)
    this.updateCritters(dt)
    this.updateGuardian(dt)
    this.updateStall(dt)
    this.checkClear()
  }

  movePaddleTo(x: number): void {
    this.paddle.moveTo(x)
  }

  movePaddleBy(delta: number): void {
    this.paddle.moveBy(delta)
  }

  /** The one action button: launches parked balls, then fires the lasers. */
  action(): boolean {
    if (this.over || this.clearing) return false

    let launched = false
    for (const ball of this.balls) {
      if (!ball.attached) continue
      this.launch(ball)
      launched = true
    }
    if (launched) {
      this.events.onLaunch?.()
      return true
    }

    if (this.paddle.mode === 'laser' && this.laserCooldown <= 0) {
      this.laserCooldown = LASER_COOLDOWN
      const offset = this.paddle.w / 2 - 6
      this.lasers.push({ x: this.paddle.x - offset, y: this.paddle.top - 6 })
      this.lasers.push({ x: this.paddle.x + offset, y: this.paddle.top - 6 })
      this.events.onLaserFired?.()
      return true
    }

    return false
  }

  private serveBall(): void {
    const ball = createBall(this.paddle.x, this.paddle.top - BALL_RADIUS - 1)
    ball.attached = true
    this.balls.push(ball)
  }

  private launch(ball: Ball): void {
    const lean = clamp(ball.offset / (this.paddle.w / 2), -1, 1)
    const angle = -Math.PI / 2 + lean * 0.5 + (this.random() - 0.5) * 0.24
    const speed = this.ballSpeed()
    ball.attached = false
    ball.vx = Math.cos(angle) * speed
    ball.vy = Math.sin(angle) * speed
  }

  private ballSpeed(): number {
    return BASE_BALL_SPEED * BALL_SPEED_FACTOR * this.def.speed * this.speedMod
  }

  private updateTimers(dt: number): void {
    if (this.blaster > 0) this.blaster = Math.max(0, this.blaster - dt)
    if (this.laserCooldown > 0) this.laserCooldown -= dt

    for (let i = this.multipliers.length - 1; i >= 0; i--) {
      this.multipliers[i].time -= dt
      if (this.multipliers[i].time <= 0) this.multipliers.splice(i, 1)
    }
  }

  private addScore(points: number): void {
    this.score += points * this.multiplier
    while (this.score >= this.nextExtraLife) {
      this.nextExtraLife += EXTRA_LIFE_STEP
      this.lives += 1
      this.events.onExtraLife?.()
    }
  }

  private updateBalls(dt: number): void {
    const target = this.ballSpeed()

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const ball = this.balls[i]

      if (ball.mini) {
        ball.life -= dt
        if (ball.life <= 0) {
          this.balls.splice(i, 1)
          continue
        }
      } else {
        ball.blaster = this.blaster > 0
      }

      if (ball.attached) {
        ball.x = this.paddle.x + ball.offset
        ball.y = this.paddle.top - ball.radius - 1
        continue
      }

      const speed = Math.hypot(ball.vx, ball.vy)
      if (speed > 0) {
        ball.vx *= target / speed
        ball.vy *= target / speed
      }

      // A fast ball would jump over a brick between two frames, so the
      // movement is cut into steps shorter than half the ball.
      const steps = Math.max(1, Math.ceil((target * dt) / (ball.radius * 0.5)))
      const stepDt = dt / steps
      for (let step = 0; step < steps; step++) {
        ball.x += ball.vx * stepDt
        ball.y += ball.vy * stepDt
        this.resolveWalls(ball)
        this.resolveBricks(ball)
        this.resolveCritters(ball)
        this.resolveGuardian(ball)
        if (this.resolvePaddle(ball)) break
        this.resolveCatcher(ball)
      }

      if (ball.y - ball.radius > FIELD_BOTTOM) {
        this.balls.splice(i, 1)
        // Losing one of several balls is part of the split reward, so a life
        // is only lost once the last ball is gone.
        if (!ball.mini && !this.balls.some((other) => !other.mini)) {
          this.afterBallLost()
        }
      }
    }
  }

  private resolveWalls(ball: Ball): void {
    const left = FIELD_LEFT + ball.radius
    const right = FIELD_RIGHT - ball.radius
    const top = FIELD_TOP + ball.radius

    if (ball.x < left) {
      ball.x = left
      ball.vx = Math.abs(ball.vx)
      this.events.onWallHit?.()
    } else if (ball.x > right) {
      ball.x = right
      ball.vx = -Math.abs(ball.vx)
      this.events.onWallHit?.()
    }

    if (ball.y < top) {
      ball.y = top
      ball.vy = Math.abs(ball.vy)
      this.events.onWallHit?.()
    }
  }

  private resolveBricks(ball: Ball): void {
    for (const brick of this.bricks.bricks) {
      if (brick.fading || brick.dormant > 0) continue

      const hit = this.circleRect(ball.x, ball.y, ball.radius, brick)
      if (!hit) continue

      if (brick.kind === 'solid') {
        this.bounce(ball, hit)
        return
      }

      if (ball.blaster || ball.mini) {
        // A burning ball keeps its line, and a brick is only broken once
        // even though the ball overlaps it for several steps.
        if (ball.lastBrick === brick.id && this.clock - ball.lastHit < 0.2)
          continue
        ball.lastBrick = brick.id
        ball.lastHit = this.clock
        this.damageBrick(brick, ball.blaster ? 99 : 1)
        continue
      }

      this.bounce(ball, hit)
      this.damageBrick(brick, 1)
      return
    }
  }

  private bounce(
    ball: Ball,
    hit: { nx: number; ny: number; depth: number },
  ): void {
    ball.x += hit.nx * hit.depth
    ball.y += hit.ny * hit.depth

    const dot = ball.vx * hit.nx + ball.vy * hit.ny
    ball.vx -= 2 * dot * hit.nx
    ball.vy -= 2 * dot * hit.ny
    this.keepBallSane(ball)
  }

  /** Keeps the ball from travelling almost flat, which never ends a stage. */
  private keepBallSane(ball: Ball): void {
    const speed = Math.hypot(ball.vx, ball.vy)
    if (speed === 0) return
    if (Math.abs(ball.vy) / speed >= MIN_VERTICAL) return

    const sign = ball.vy < 0 ? -1 : 1
    ball.vy = sign * speed * MIN_VERTICAL
    ball.vx =
      (ball.vx < 0 ? -1 : 1) *
      speed *
      Math.sqrt(1 - MIN_VERTICAL * MIN_VERTICAL)
  }

  private resolvePaddle(ball: Ball): boolean {
    if (ball.vy <= 0) return false

    const top = this.paddle.top
    if (
      ball.y + ball.radius < top ||
      ball.y - ball.radius > this.paddle.bottom
    ) {
      return false
    }

    for (const segment of this.paddle.segments) {
      const reach = ball.radius * 0.5
      if (ball.x < segment.left - reach || ball.x > segment.right + reach)
        continue

      const offset = this.paddle.offsetOf(ball.x, segment)
      ball.y = top - ball.radius - 0.5

      if (this.paddle.mode === 'attach' && !ball.mini) {
        ball.attached = true
        ball.offset = Math.max(
          -this.paddle.w / 2 + ball.radius,
          Math.min(this.paddle.w / 2 - ball.radius, ball.x - this.paddle.x),
        )
        ball.vx = 0
        ball.vy = 0
      } else {
        const angle = -Math.PI / 2 + offset * MAX_DEFLECT
        const speed = this.ballSpeed()
        ball.vx = Math.cos(angle) * speed
        ball.vy = Math.sin(angle) * speed
      }

      this.events.onPaddleHit?.(ball.x)
      return true
    }

    return false
  }

  private resolveCatcher(ball: Ball): void {
    if (this.catcher <= 0 || ball.vy <= 0) return
    if (ball.y + ball.radius < CATCHER_Y) return

    ball.y = CATCHER_Y - ball.radius
    ball.vy = -Math.abs(ball.vy)
    this.catcher -= 1
    this.events.onCatcherSave?.(ball.x)
  }

  private resolveCritters(ball: Ball): void {
    for (const critter of this.critters) {
      if (!critter.alive) continue

      const dx = ball.x - critter.x
      const dy = ball.y - critter.y
      const reach = ball.radius + critter.radius
      const distanceSq = dx * dx + dy * dy
      if (distanceSq > reach * reach) continue

      const distance = Math.sqrt(distanceSq) || 1
      this.bounce(ball, {
        nx: dx / distance,
        ny: dy / distance,
        depth: reach - distance,
      })
      this.killCritter(critter)
      return
    }
  }

  private resolveGuardian(ball: Ball): void {
    const guardian = this.guardian
    if (!guardian || !guardian.alive) return

    const hit = this.circleRect(ball.x, ball.y, ball.radius, guardian)
    if (!hit) return

    this.bounce(ball, hit)
    this.hitGuardian(guardian, ball.blaster ? 2 : 1)
  }

  private hitGuardian(guardian: Guardian, damage: number): void {
    guardian.hp -= damage
    guardian.flash = 1
    this.stallTimer = 0
    this.guardianHits += 1
    this.events.onGuardianHit?.(guardian)

    if (this.guardianHits % GUARDIAN_HIT_DROP === 0) {
      this.dropPowerUp(guardian.x, guardian.y + guardian.h / 2)
    }

    if (guardian.hp <= 0) {
      guardian.hp = 0
      guardian.alive = false
      // The points for a guardian are paid out with the clear bonus, so a
      // guardian is only ever worth one prize.
      this.events.onGuardianDefeated?.(guardian)
    }
  }

  private damageBrick(brick: Brick, damage: number): void {
    const result = this.bricks.hit(brick, damage)
    if (result === 'none') return
    this.stallTimer = 0

    if (result === 'hit') {
      this.addScore(SCORE.toughHit)
      this.events.onBrickHit?.(brick)
      return
    }

    this.addScore(brickScore(brick.kind))
    this.events.onBrickBreak?.(brick)

    if (brick.kind === 'bomb') {
      this.events.onExplosion?.(brick.x, brick.y)
      for (const neighbor of this.bricks.neighbors(brick)) {
        this.damageBrick(neighbor, 1)
      }
    } else if (brick.kind === 'plague') {
      this.spreadPlague(brick)
    } else if (brick.kind === 'secret') {
      this.pendingSecret = true
      this.beginClear(SECRET_DELAY, [])
    }

    if (brick.kind !== 'secret') this.maybeDrop(brick)
  }

  private spreadPlague(brick: Brick): void {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue
        const row = brick.row + dr
        const col = brick.col + dc
        if (!this.bricks.isFree(row, col)) continue
        this.bricks.add('normal', row, col, Math.floor(this.random() * 6))
      }
    }
  }

  private maybeDrop(brick: Brick): void {
    if (this.random() >= this.def.drop) return
    this.dropPowerUp(brick.x, brick.y)
  }

  private dropPowerUp(x: number, y: number): void {
    const kind = randomPowerUpKind(this.random, {
      critters: this.critters.length > 0 || this.critterQueue.length > 0,
      secret: this.secret,
    })
    this.powerUps.push(
      createPowerUp(
        kind,
        x - POWER_UP_SIZE / 2,
        y - POWER_UP_SIZE / 2,
        POWER_UP_FALL_SPEED,
      ),
    )
  }

  private updatePowerUps(dt: number): void {
    for (let i = this.powerUps.length - 1; i >= 0; i--) {
      const powerUp = this.powerUps[i]
      powerUp.y += powerUp.vy * dt

      const caught =
        powerUp.y + powerUp.h >= this.paddle.top &&
        powerUp.y <= this.paddle.bottom &&
        powerUp.x + powerUp.w >= this.paddle.x - this.paddle.half &&
        powerUp.x <= this.paddle.x + this.paddle.half

      if (caught) {
        this.powerUps.splice(i, 1)
        this.applyPowerUp(powerUp.kind, powerUp.x, powerUp.y)
        continue
      }

      if (powerUp.y > FIELD_BOTTOM) this.powerUps.splice(i, 1)
    }
  }

  private applyPowerUp(kind: PowerUpKind, x: number, y: number): void {
    this.addScore(SCORE.powerUp)

    switch (kind) {
      case 'divide':
        this.multiplyBalls(3)
        break
      case 'eight':
        this.multiplyBalls(8)
        break
      case 'blaster':
        this.blaster = BLASTER_DURATION
        break
      case 'slow':
        this.speedMod = this.speedMod === FAST_FACTOR ? 1 : SLOW_FACTOR
        break
      case 'fast':
        this.speedMod = this.speedMod === SLOW_FACTOR ? 1 : FAST_FACTOR
        break
      case 'life':
        this.lives += 1
        this.events.onExtraLife?.()
        break
      case 'catcher':
        this.catcher = CATCHER_SAVES
        break
      case 'flash':
        for (const critter of this.critters) this.killCritter(critter)
        break
      case 'x2':
        this.multipliers.push({ value: 2, time: MULTIPLIER_DURATION })
        break
      case 'x3':
        this.multipliers.push({ value: 3, time: MULTIPLIER_DURATION })
        break
      default:
        this.paddle.mode = kind
    }

    this.events.onPowerUpCaught?.(kind, x, y)
  }

  /** Every ball in play becomes the given number of balls. */
  private multiplyBalls(factor: number): void {
    const sources = this.balls.filter((ball) => !ball.mini)
    const spread = factor > 3 ? 0.26 : 0.4

    for (const ball of sources) {
      const heading = ball.attached
        ? -Math.PI / 2
        : Math.atan2(ball.vy, ball.vx)
      const speed = this.ballSpeed()

      for (let i = 1; i < factor && this.balls.length < MAX_BALLS; i++) {
        const angle = heading + (i - (factor - 1) / 2) * spread
        const twin = createBall(ball.x, ball.y)
        twin.attached = ball.attached
        twin.offset = ball.offset
        twin.vx = Math.cos(angle) * speed
        twin.vy = Math.sin(angle) * speed
        this.balls.push(twin)
      }
    }
  }

  private updateLasers(dt: number): void {
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const laser = this.lasers[i]
      laser.y -= LASER_SPEED * dt
      let spent = laser.y < FIELD_TOP

      if (!spent) {
        for (const brick of this.bricks.bricks) {
          if (brick.fading || brick.dormant > 0) continue
          if (Math.abs(laser.x - brick.x) > brick.w / 2) continue
          if (Math.abs(laser.y - brick.y) > brick.h / 2) continue
          this.damageBrick(brick, 1)
          spent = true
          break
        }
      }

      // A star brick ends the stage at once and clears every list.
      if (this.clearing) return

      if (!spent) {
        for (const critter of this.critters) {
          if (!critter.alive) continue
          if (
            Math.hypot(laser.x - critter.x, laser.y - critter.y) >
            critter.radius + 4
          ) {
            continue
          }
          this.killCritter(critter)
          spent = true
          break
        }
      }

      const guardian = this.guardian
      if (!spent && guardian?.alive) {
        if (
          Math.abs(laser.x - guardian.x) <= guardian.w / 2 &&
          Math.abs(laser.y - guardian.y) <= guardian.h / 2
        ) {
          this.hitGuardian(guardian, 1)
          spent = true
        }
      }

      if (spent) this.lasers.splice(i, 1)
    }
  }

  private killCritter(critter: Critter): void {
    if (!critter.alive) return
    critter.alive = false
    this.stallTimer = 0
    this.addScore(SCORE.critter)
    this.events.onCritterKilled?.(critter)

    if (critter.kind === 'breaker') {
      const speed = this.ballSpeed()
      for (let i = 0; i < 4 && this.balls.length < MAX_BALLS; i++) {
        const angle = Math.PI / 4 + (i * Math.PI) / 2
        this.balls.push(
          createMiniBall(
            critter.x,
            critter.y,
            Math.cos(angle) * speed,
            Math.sin(angle) * speed,
            MINI_BALL_LIFE,
          ),
        )
      }
    } else if (critter.kind === 'exploder') {
      this.events.onExplosion?.(critter.x, critter.y)
      for (const brick of this.bricks.bricks.slice()) {
        if (brick.kind === 'solid' || brick.fading) continue
        if (
          Math.hypot(brick.x - critter.x, brick.y - critter.y) > EXPLODER_REACH
        ) {
          continue
        }
        this.damageBrick(brick, 1)
      }
    }
  }

  private updateCritters(dt: number): void {
    if (this.critterQueue.length > 0) {
      this.critterTimer -= dt
      if (this.critterTimer <= 0) {
        this.critterTimer = CRITTER_SPAWN_DELAY
        const kind = this.critterQueue.shift()
        if (kind)
          this.spawnCritter(
            kind,
            (FIELD_LEFT + FIELD_RIGHT) / 2,
            FIELD_TOP + 260,
          )
      }
    }

    for (let i = this.critters.length - 1; i >= 0; i--) {
      // An exploding critter can end the stage, which clears the list.
      if (this.clearing) return

      const critter = this.critters[i]
      if (!critter.alive) {
        this.critters.splice(i, 1)
        continue
      }

      const cell = stepCritter(critter, dt, this.random)
      if (cell && this.bricks.add('normal', cell.row, cell.col, 0)) {
        critter.alive = false
        this.events.onCritterKilled?.(critter)
        this.critters.splice(i, 1)
        continue
      }

      // A critter that drifts into the paddle is smashed.
      if (
        critter.y + critter.radius >= this.paddle.top &&
        critter.y - critter.radius <= this.paddle.bottom &&
        this.paddle.segments.some(
          (segment) =>
            critter.x >= segment.left - critter.radius &&
            critter.x <= segment.right + critter.radius,
        )
      ) {
        this.killCritter(critter)
        this.critters.splice(i, 1)
      }
    }
  }

  private spawnCritter(kind: CritterKind, x: number, y: number): void {
    this.critters.push(createCritter(kind, x, y, this.random))
  }

  private updateGuardian(dt: number): void {
    const guardian = this.guardian
    if (!guardian || !guardian.alive) return

    const step = stepGuardian(guardian, dt)
    if (step.shot) {
      this.projectiles.push({
        x: step.shot.x,
        y: step.shot.y,
        vy: PROJECTILE_SPEED,
        radius: 7,
      })
    }
    if (step.spawnCritter && this.critters.length < MAX_GUARDIAN_CRITTERS) {
      const kinds: CritterKind[] = ['drifter', 'darter', 'breaker']
      this.spawnCritter(
        kinds[guardian.tier % kinds.length],
        guardian.x,
        guardian.y + 50,
      )
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const shot = this.projectiles[i]
      shot.y += shot.vy * dt

      const hitsPaddle =
        shot.y + shot.radius >= this.paddle.top &&
        shot.y - shot.radius <= this.paddle.bottom &&
        this.paddle.segments.some(
          (segment) => shot.x >= segment.left && shot.x <= segment.right,
        )

      if (hitsPaddle) {
        this.paddle.shattered = SHATTER_DURATION
        this.events.onPaddleShatter?.()
        this.projectiles.splice(i, 1)
        continue
      }

      if (shot.y - shot.radius > FIELD_BOTTOM) this.projectiles.splice(i, 1)
    }
  }

  /**
   * A ball can settle into a loop that touches nothing. Turning it a little
   * is enough to break the loop without the player noticing.
   */
  private updateStall(dt: number): void {
    this.stallTimer += dt
    if (this.stallTimer < STALL_LIMIT) return
    this.stallTimer = 0

    for (const ball of this.balls) {
      if (ball.attached) continue
      const angle = Math.atan2(ball.vy, ball.vx) + (this.random() - 0.5) * 0.9
      const speed = this.ballSpeed()
      ball.vx = Math.cos(angle) * speed
      ball.vy = Math.sin(angle) * speed
    }
  }

  private afterBallLost(): void {
    // A ball that drops out after the last brick is gone costs nothing.
    if (this.clearing) return

    // The bonus stage is free: the ball simply comes back.
    if (this.secret) {
      this.serveBall()
      return
    }

    this.lives -= 1
    this.lifeLost = true
    this.events.onLifeLost?.()

    if (this.lives <= 0) {
      this.lives = 0
      this.over = true
      this.events.onGameOver?.(false)
      return
    }

    this.serveBall()
  }

  private checkClear(): void {
    if (this.clearing || this.pendingSecret) return
    if (this.bricks.remaining > 0) return
    if (this.guardian?.alive) return

    const bonuses: LevelBonus[] = []
    if (!this.secret) {
      if (this.guardian) {
        bonuses.push({ key: 'guardian', points: 1000 * this.guardian.tier })
      }
      if (!this.lifeLost)
        bonuses.push({ key: 'survivor', points: SCORE.survivor })
      if (this.bricks.pendingRespawns === 0 && this.critters.length === 0) {
        bonuses.push({ key: 'completion', points: SCORE.completion })
      }
      if (this.levelTime < 60) {
        bonuses.push({ key: 'oneMinute', points: SCORE.oneMinute })
      } else if (this.levelTime < 120) {
        bonuses.push({ key: 'twoMinute', points: SCORE.twoMinute })
      }
    }

    this.beginClear(CLEAR_DELAY, bonuses)
  }

  private beginClear(delay: number, bonuses: LevelBonus[]): void {
    for (const bonus of bonuses) this.score += bonus.points
    this.clearing = true
    this.clearTimer = delay
    this.critters.length = 0
    this.critterQueue.length = 0
    this.powerUps.length = 0
    this.projectiles.length = 0
    this.lasers.length = 0
    this.events.onLevelClear?.({
      level: this.level,
      secret: this.secret,
      bonuses,
    })
  }

  private advance(): void {
    if (this.pendingSecret) {
      this.events.onSecretEnter?.()
      this.loadLevel(this.level, true)
      return
    }

    if (this.level >= LEVEL_COUNT) {
      this.over = true
      this.won = true
      this.events.onGameOver?.(true)
      return
    }

    this.loadLevel(this.level + 1)
  }

  /** The distance between a circle and a box, or null when they miss. */
  private circleRect(
    cx: number,
    cy: number,
    radius: number,
    box: { x: number; y: number; w: number; h: number },
  ): { nx: number; ny: number; depth: number } | null {
    const left = box.x - box.w / 2
    const right = box.x + box.w / 2
    const top = box.y - box.h / 2
    const bottom = box.y + box.h / 2

    const closestX = Math.min(Math.max(cx, left), right)
    const closestY = Math.min(Math.max(cy, top), bottom)
    const dx = cx - closestX
    const dy = cy - closestY
    const distanceSq = dx * dx + dy * dy

    if (distanceSq > radius * radius) return null

    if (distanceSq > 0) {
      const distance = Math.sqrt(distanceSq)
      return { nx: dx / distance, ny: dy / distance, depth: radius - distance }
    }

    // The circle sits inside the box, so the shortest way out decides the
    // normal.
    const toLeft = cx - left
    const toRight = right - cx
    const toTop = cy - top
    const toBottom = bottom - cy
    const smallest = Math.min(toLeft, toRight, toTop, toBottom)

    if (smallest === toLeft) return { nx: -1, ny: 0, depth: radius + toLeft }
    if (smallest === toRight) return { nx: 1, ny: 0, depth: radius + toRight }
    if (smallest === toTop) return { nx: 0, ny: -1, depth: radius + toTop }
    return { nx: 0, ny: 1, depth: radius + toBottom }
  }
}
