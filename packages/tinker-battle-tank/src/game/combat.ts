import each from 'licia/each'
import filter from 'licia/filter'
import {
  BULLET_EXPLOSION_SPREAD,
  BULLET_EXPLOSION_THRESHOLD,
  BULLET_SIZE,
  FIELD_SIZE,
  PLAYER_FREEZE_DURATION,
  PLAYER_RESPAWN_DELAY,
  STEEL_POWER,
  TANK_KILL_SCORE,
} from './constants'
import { bulletRect, isInField, tankRect } from './levels/battlefield'
import { bulletInterval, bulletLimit, bulletPower, bulletSpeed } from './tanks'
import type { Bullet, PlayerState, Tank } from './types'
import { mergeRects, testCollide } from '../lib/util'
import type { Battle } from './game'

/** Smallest step a bullet takes, so fast shells still catch thin walls. */
const BULLET_SUBSTEP = 0.05

function bulletStartPosition(tank: Tank) {
  // Centre on the tank cell — 6/16 was a half-pixel short and read as left-biased.
  const mid = (1 - BULLET_SIZE) / 2
  switch (tank.direction) {
    case 'up':
      return { x: tank.x + mid, y: tank.y }
    case 'down':
      return { x: tank.x + mid, y: tank.y + 1 - BULLET_SIZE }
    case 'left':
      return { x: tank.x, y: tank.y + mid }
    default:
      return { x: tank.x + 1 - BULLET_SIZE, y: tank.y + mid }
  }
}

/** The area a bullet clears when it breaks through terrain. */
function spreadBulletRect(bullet: Bullet) {
  const rect = bulletRect(bullet.x, bullet.y)
  const value = BULLET_EXPLOSION_SPREAD + BULLET_EXPLOSION_THRESHOLD
  if (bullet.direction === 'up' || bullet.direction === 'down') {
    rect.x -= value
    rect.width += 2 * value
    rect.y -= BULLET_EXPLOSION_THRESHOLD
    rect.height += BULLET_EXPLOSION_THRESHOLD
  } else {
    rect.x -= BULLET_EXPLOSION_THRESHOLD
    rect.width += 2 * BULLET_EXPLOSION_THRESHOLD
    rect.y -= value
    rect.height += 2 * value
  }
  return rect
}

/** Firing, shells in flight, and what a shell does when it lands. */
export class Combat {
  private readonly battle: Battle
  bullets: Bullet[] = []
  private readonly removedBullets = new Set<number>()

  constructor(battle: Battle) {
    this.battle = battle
  }

  /** Tick the per-tank timers: reload, helmet and friendly-fire freeze. */
  updateTankTimers(dt: number) {
    for (const tank of this.battle.tanks) {
      if (tank.cooldown > 0) tank.cooldown -= dt
      if (tank.helmetDuration > 0) tank.helmetDuration -= dt
      if (tank.frozenTimeout > 0) {
        tank.frozenTimeout -= dt
        tank.visible = Math.floor(this.battle.clock / 110) % 2 === 0
        if (tank.frozenTimeout <= 0) tank.visible = true
      }
    }
  }

  tryFire(tank: Tank) {
    if (tank.spawnProgress < 1) return
    if (tank.cooldown > 0) return
    if (tank.side === 'bot' && this.battle.spawner.isFrozen()) return

    const owned = filter(this.bullets, (bullet) => bullet.ownerId === tank.id)
    if (owned.length >= bulletLimit(tank)) return

    const { x, y } = bulletStartPosition(tank)
    const bullet: Bullet = {
      id: this.battle.nextId++,
      ownerId: tank.id,
      side: tank.side,
      x,
      y,
      lastX: x,
      lastY: y,
      direction: tank.direction,
      speed: bulletSpeed(tank),
      power: bulletPower(tank),
    }

    this.bullets.push(bullet)
    // Sync the mesh before sampling the gun tip so flash / shot height match.
    this.battle.scene.updateTank(tank, this.battle.clock)
    this.battle.scene.addBullet(bullet)
    this.battle.scene.spawnMuzzleFlash(tank.id, tank.direction)
    tank.cooldown = bulletInterval(tank)

    this.battle.audio.play('bullet_shot', tank.side === 'player' ? 1 : 0.22)
  }

  updateBullets(dt: number) {
    const survivors: Bullet[] = []

    for (const bullet of this.bullets) {
      if (this.removedBullets.has(bullet.id)) continue

      // Bullets keep flying after their owner dies (reference TankRecord note).
      const travelled = (bullet.speed * dt) / 1000
      const steps = Math.max(1, Math.ceil(travelled / BULLET_SUBSTEP))
      const stepLength = travelled / steps

      let exploded = false
      for (let step = 0; step < steps && !exploded; step += 1) {
        bullet.lastX = bullet.x
        bullet.lastY = bullet.y
        const next = { x: bullet.x, y: bullet.y }
        switch (bullet.direction) {
          case 'up':
            next.y -= stepLength
            break
          case 'down':
            next.y += stepLength
            break
          case 'left':
            next.x -= stepLength
            break
          case 'right':
            next.x += stepLength
            break
        }
        bullet.x = next.x
        bullet.y = next.y

        exploded = this.resolveBulletCollision(bullet)
      }

      if (exploded) {
        this.removedBullets.add(bullet.id)
        continue
      }

      this.battle.scene.updateBullet(bullet, this.battle.clock)
      survivors.push(bullet)
    }

    // A cancelled bullet can already be in survivors if it moved first.
    this.bullets = survivors.filter(
      (bullet) => !this.removedBullets.has(bullet.id),
    )
    each([...this.removedBullets], (id) => this.battle.scene.removeBullet(id))
    this.removedBullets.clear()
  }

  /** Returns true when the bullet was consumed by a collision. */
  private resolveBulletCollision(bullet: Bullet) {
    const current = bulletRect(bullet.x, bullet.y)
    const previous = bulletRect(bullet.lastX, bullet.lastY)
    const swept = mergeRects(current, previous)

    if (!isInField(current)) {
      this.detonateBullet(bullet, bullet.x, bullet.y, 0xffcf7a, 0.5, 'border')
      return true
    }

    let hitBrick = false
    this.battle.field.forEachBrick(swept, (index) => {
      if (hitBrick || !this.battle.field.bricks[index]) return
      if (testCollide(this.battle.field.brickRect(index), swept))
        hitBrick = true
    })
    if (hitBrick) {
      this.detonateBullet(bullet, bullet.x, bullet.y, 0xd97b52, 0.7, 'brick')
      return true
    }

    // Steel before eagle so shovel walls can stop a shot (splash may still
    // reach the eagle via spread, matching the reference).
    let hitSteel = false
    this.battle.field.forEachSteel(swept, (index) => {
      if (hitSteel || !this.battle.field.steels[index]) return
      if (testCollide(this.battle.field.steelRect(index), swept))
        hitSteel = true
    })
    if (hitSteel) {
      this.detonateBullet(bullet, bullet.x, bullet.y, 0xdfe7f2, 0.7, 'steel')
      return true
    }

    const eagle = this.battle.field.eagleRect()
    if (eagle && testCollide(eagle, swept)) {
      this.detonateBullet(bullet, bullet.x, bullet.y, 0xffd98a, 1)
      return true
    }

    for (const tank of this.battle.tanks) {
      if (!tank.alive || tank.id === bullet.ownerId) continue
      if (tank.spawnProgress < 1) continue
      if (!testCollide(tankRect(tank.x, tank.y), swept, -0.02 / 16)) continue

      if (bullet.side === 'player' && tank.side === 'player') {
        this.freezePlayerTank(tank)
        this.detonateBullet(bullet, bullet.x, bullet.y, 0x9fd8ff, 0.5)
        return true
      }

      if (bullet.side === 'bot' && tank.side === 'bot') {
        continue
      }

      // Helmet absorbs bot bullets without an explosion or terrain splash.
      if (
        bullet.side === 'bot' &&
        tank.side === 'player' &&
        tank.helmetDuration > 0
      ) {
        return true
      }

      this.damageTank(tank, bullet)
      this.detonateBullet(bullet, bullet.x, bullet.y, 0xffb347, 0.6)
      return true
    }

    // Bullet-bullet: both cancel with a small spark (no terrain splash).
    for (const other of this.bullets) {
      if (other.id === bullet.id) continue
      if (this.removedBullets.has(other.id)) continue
      if (!testCollide(bulletRect(other.x, other.y), swept)) continue
      const cx = (bullet.x + other.x) * 0.5 + BULLET_SIZE / 2
      const cy = (bullet.y + other.y) * 0.5 + BULLET_SIZE / 2
      this.battle.scene.spawnBulletSparks(cx, cy)
      this.removedBullets.add(other.id)
      return true
    }

    return false
  }

  /**
   * Explodes a bullet and applies the reference splash: bricks always, steels
   * when power is high enough, eagle when the spread overlaps it.
   */
  private detonateBullet(
    bullet: Bullet,
    x: number,
    y: number,
    color: number,
    scale: number,
    surface?: 'brick' | 'steel' | 'border',
  ) {
    this.destroyBricksAround(bullet)
    if (bullet.power >= STEEL_POWER) {
      this.destroySteelsAround(bullet)
    }
    this.destroyEagleIfSpreadHits(bullet)

    // Bullet x/y is the hitbox corner; centre it to match the missile mesh.
    this.battle.scene.spawnExplosion(
      x + BULLET_SIZE / 2,
      y + BULLET_SIZE / 2,
      color,
      scale,
      0.4,
    )
    if (bullet.side !== 'player') return
    if (surface === 'brick') {
      this.battle.audio.play('bullet_hit_2', 0.7)
    } else if (surface === 'steel' || surface === 'border') {
      this.battle.audio.play('bullet_hit_1', 0.7)
    }
  }

  private destroyBricksAround(bullet: Bullet) {
    const spread = spreadBulletRect(bullet)
    this.battle.field.forEachBrick(spread, (index) => {
      if (!this.battle.field.bricks[index]) return
      this.battle.field.destroyBrick(index)
      this.battle.scene.hideBrick(index)
      this.battle.scene.spawnBrickDebris(index, bullet.direction)
    })
  }

  private destroySteelsAround(bullet: Bullet) {
    const spread = spreadBulletRect(bullet)
    this.battle.field.forEachSteel(spread, (index) => {
      if (!this.battle.field.steels[index]) return
      this.battle.field.steels[index] = 0
      this.battle.scene.hideSteel(index)
    })
  }

  private damageTank(tank: Tank, bullet: Bullet) {
    // Power-up carriers drop their item on the first hit, even if they survive.
    if (tank.side === 'bot' && tank.withPowerUp) {
      tank.withPowerUp = false
      this.battle.powerUps.spawnPowerUp()
    }

    if (tank.side === 'player') {
      this.killTank(tank, bullet, 'bullet')
      return
    }

    tank.hp -= 1
    if (tank.hp > 0) {
      return
    }
    this.killTank(tank, bullet, 'bullet')
  }

  killTank(
    tank: Tank,
    bullet: Bullet | null,
    method: 'bullet' | 'grenade',
    creditedPlayer?: PlayerState,
  ) {
    tank.alive = false
    tank.moving = false
    this.battle.scene.removeTank(tank.id)
    this.battle.spawner.forgetBot(tank.id)

    const palette = tank.side === 'player' ? 0xf5b642 : 0xff9a3c
    const cx = tank.x + 0.5
    const cy = tank.y + 0.5
    this.battle.scene.spawnExplosion(cx, cy, palette, 1.0, 0.32)
    this.battle.scene.spawnCrater(cx, cy, 0.95)
    this.battle.audio.play('explosion_1')

    if (tank.side === 'bot') {
      this.battle.spawner.onBotKilled()

      const player =
        creditedPlayer ??
        (bullet
          ? (() => {
              const owner = this.battle.tanks.find(
                (t) => t.id === bullet.ownerId,
              )
              return owner && owner.side === 'player'
                ? this.battle.players.playerAt(owner.playerIndex)
                : undefined
            })()
          : undefined)
      if (!player) return

      // Reference always increments kill counts; score only for bullet kills.
      player.kills[tank.level] += 1
      if (method === 'bullet') {
        player.score += TANK_KILL_SCORE[tank.level]
        this.battle.players.checkLifeBonus(player)
      }
      this.battle.players.updatePlayerHud(player)
      return
    }

    // A player tank was destroyed — life was already spent at spawn time.
    const player = this.battle.players.playerAt(tank.playerIndex)
    if (!player) return
    player.activeTankId = -1
    player.isSpawning = false
    if (player.lives > 0) {
      player.respawnTimer = PLAYER_RESPAWN_DELAY
    } else {
      player.respawnTimer = 0
    }
    this.battle.players.updatePlayerHud(player)
  }

  private freezePlayerTank(tank: Tank) {
    tank.frozenTimeout = PLAYER_FREEZE_DURATION
    tank.visible = false
  }

  bulletCount() {
    return this.bullets.length
  }

  /** Forget every shell — the stage is being torn down. */
  reset() {
    this.bullets = []
  }

  // ------------------------------------------------------------------- eagle

  destroyEagleIfSpreadHits(bullet: Bullet) {
    const eagle = this.battle.field.eagleRect()
    if (!eagle) return
    if (testCollide(eagle, spreadBulletRect(bullet))) {
      this.destroyEagle()
    }
  }

  destroyEagle() {
    if (!this.battle.field.eagle) return
    const cx = this.battle.field.eagle.x + 0.5
    const cy = this.battle.field.eagle.y + 0.5
    this.battle.field.eagle = null
    this.battle.scene.setEagleAlive(false)
    this.battle.scene.spawnExplosion(cx, cy, 0xffd98a, 1.15, 0.35)
    this.battle.scene.spawnCrater(cx, cy, 1.1)
    this.battle.audio.play('explosion_2')
    this.battle.stageFlow.endGame('eagle')
  }

  /**
   * True when any cardinal approach to the eagle has a clear firing lane —
   * approximates the reference fire-resist check around the eagle spot.
   */
  eagleCanBeHitDirectly() {
    const eagle = this.battle.field.eagle
    if (!eagle) return false
    const centre = { x: eagle.x + 0.5, y: eagle.y + 0.5 }
    const rays: [number, number][] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]

    for (const [vx, vy] of rays) {
      let clear = true
      for (let step = 1; step < 40; step += 1) {
        const x = centre.x + vx * step * 0.25
        const y = centre.y + vy * step * 0.25
        if (x < 0 || y < 0 || x >= FIELD_SIZE || y >= FIELD_SIZE) break
        const rect = { x: x - 0.02, y: y - 0.02, width: 0.04, height: 0.04 }
        let blocked = false
        this.battle.field.forEachBrick(rect, (index) => {
          if (this.battle.field.bricks[index]) blocked = true
        })
        this.battle.field.forEachSteel(rect, (index) => {
          if (this.battle.field.steels[index]) blocked = true
        })
        if (blocked) {
          clear = false
          break
        }
      }
      if (clear) return true
    }

    return false
  }
}
