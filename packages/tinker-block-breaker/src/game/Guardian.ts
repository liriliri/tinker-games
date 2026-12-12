import { FIELD_LEFT, FIELD_RIGHT, FIELD_TOP } from './constants'

export interface Guardian {
  /** 1 for stage 20, up to 10 for stage 200. */
  tier: number
  x: number
  y: number
  w: number
  h: number
  hp: number
  maxHp: number
  vx: number
  age: number
  /** Counts down to the next shot and to the next critter. */
  fireTimer: number
  spawnTimer: number
  /** Fades from 1 to 0 after every hit, for the view to flash. */
  flash: number
  alive: boolean
}

export interface Projectile {
  x: number
  y: number
  vy: number
  radius: number
}

export interface GuardianStep {
  /** Where a shot leaves the body, or null when it holds its fire. */
  shot: { x: number; y: number } | null
  spawnCritter: boolean
}

export function createGuardian(tier: number): Guardian {
  const hp = 10 + tier * 5
  return {
    tier,
    x: (FIELD_LEFT + FIELD_RIGHT) / 2,
    y: FIELD_TOP + 78,
    w: 176,
    h: 64,
    hp,
    maxHp: hp,
    vx: 50 + tier * 12,
    age: 0,
    fireTimer: 4,
    spawnTimer: 9,
    flash: 0,
    alive: true,
  }
}

/** How often a guardian shoots, in seconds. Lower tiers never shoot. */
function fireInterval(tier: number): number {
  return Math.max(2.2, 6.5 - tier * 0.4)
}

export function stepGuardian(guardian: Guardian, dt: number): GuardianStep {
  const step: GuardianStep = { shot: null, spawnCritter: false }
  guardian.age += dt
  if (guardian.flash > 0) guardian.flash = Math.max(0, guardian.flash - dt * 4)

  guardian.x += guardian.vx * dt
  const half = guardian.w / 2
  if (guardian.x < FIELD_LEFT + half + 4) {
    guardian.x = FIELD_LEFT + half + 4
    guardian.vx = Math.abs(guardian.vx)
  } else if (guardian.x > FIELD_RIGHT - half - 4) {
    guardian.x = FIELD_RIGHT - half - 4
    guardian.vx = -Math.abs(guardian.vx)
  }

  if (guardian.tier >= 3) {
    guardian.fireTimer -= dt
    if (guardian.fireTimer <= 0) {
      guardian.fireTimer = fireInterval(guardian.tier)
      step.shot = { x: guardian.x, y: guardian.y + guardian.h / 2 }
    }
  }

  if (guardian.tier >= 4) {
    guardian.spawnTimer -= dt
    if (guardian.spawnTimer <= 0) {
      guardian.spawnTimer = 12
      step.spawnCritter = true
    }
  }

  return step
}
