import filter from 'licia/filter'
import find from 'licia/find'
import random from 'licia/random'
import remove from 'licia/remove'
import sample from 'licia/sample'
import some from 'licia/some'
import {
  BOT_FREEZE_DURATION,
  FIELD_SIZE,
  HELMET_DURATION,
  POWER_UP_BLINK_INTERVAL,
  POWER_UP_NAMES,
  POWER_UP_SCORE,
  STAR_PICKED_BY_ARMOR_TANK_SCORE,
} from './constants'
import { isMaxLevel, nextTankLevel } from './tanks'
import type { PlayerState, PowerUp, PowerUpName, Tank } from './types'
import { testCollide } from '../lib/util'
import { tankRect } from './levels/battlefield'
import type { Battle } from './game'

/** The items lying on the field and what picking one up does. */
export class PowerUps {
  private readonly battle: Battle
  private items: PowerUp[] = []

  constructor(battle: Battle) {
    this.battle = battle
  }

  list() {
    return this.items
  }

  /** Forget every item — the stage is being torn down. */
  reset() {
    this.items = []
  }

  spawnPowerUp() {
    const name = this.choosePowerUp()
    const position = this.findPowerUpPosition()
    if (!position) return

    const powerUp: PowerUp = {
      id: this.battle.nextId++,
      name,
      x: position.x,
      y: position.y,
      visible: true,
      lifetime: Number.POSITIVE_INFINITY,
    }
    this.items.push(powerUp)
    this.battle.scene.addPowerUp(powerUp)
    this.battle.audio.play('powerup_appear')
  }

  private choosePowerUp(): PowerUpName {
    const eagle = this.battle.field.eagle
    if (eagle && this.battle.combat.eagleCanBeHitDirectly()) {
      if (random(0, 1, true) < 0.5) return 'shovel'
    }
    const hasBasicTank = some(this.battle.players.all(), (player) => {
      const active = find(
        this.battle.tanks,
        (tank) => tank.id === player.activeTankId,
      )
      return !!(active && active.level === 'basic')
    })
    if (hasBasicTank && random(0, 1, true) < 0.4) return 'star'
    return sample(POWER_UP_NAMES, 1)[0]
  }

  /**
   * Picks a power-up spawn like the reference: half-cell steps where 1–3 of
   * the centre quarters overlap solid terrain (not fully clear / fully blocked).
   */
  private findPowerUpPosition() {
    const candidates: { x: number; y: number }[] = []
    const eagle = this.battle.field.eagleRect()

    for (let y = 0; y < FIELD_SIZE - 1; y += 0.5) {
      for (let x = 0; x < FIELD_SIZE - 1; x += 0.5) {
        let collideCount = 0
        const parts = [
          { x: x + 0.25, y: y + 0.25, width: 0.25, height: 0.25 },
          { x: x + 0.5, y: y + 0.25, width: 0.25, height: 0.25 },
          { x: x + 0.25, y: y + 0.5, width: 0.25, height: 0.25 },
          { x: x + 0.5, y: y + 0.5, width: 0.25, height: 0.25 },
        ]

        for (const part of parts) {
          let hit = false
          this.battle.field.forEachBrick(part, (index) => {
            if (!hit && this.battle.field.bricks[index]) hit = true
          })
          if (!hit) {
            this.battle.field.forEachSteel(part, (index) => {
              if (!hit && this.battle.field.steels[index]) hit = true
            })
          }
          if (!hit) {
            this.battle.field.forEachCell(part, (index) => {
              if (!hit && this.battle.field.rivers[index]) hit = true
            })
          }
          if (!hit && eagle && testCollide(eagle, part)) hit = true
          if (hit) collideCount += 1
        }

        if (collideCount >= 1 && collideCount <= 3) {
          // Store the centre of the 1-cell power-up sprite.
          candidates.push({ x: x + 0.5, y: y + 0.5 })
        }
      }
    }

    if (candidates.length === 0) return null
    return sample(candidates, 1)[0]
  }

  updatePowerUps(dt: number) {
    for (const powerUp of this.items) {
      powerUp.lifetime -= dt
      powerUp.visible =
        Math.floor(this.battle.clock / POWER_UP_BLINK_INTERVAL) % 2 === 0

      for (const tank of this.battle.tanks) {
        if (!tank.alive || tank.side !== 'player') continue
        if (tank.spawnProgress < 1) continue
        // Reference power-up hitbox is the centre half of the 1-cell sprite.
        const rect = {
          x: powerUp.x - 0.25,
          y: powerUp.y - 0.25,
          width: 0.5,
          height: 0.5,
        }
        if (!testCollide(rect, tankRect(tank.x, tank.y))) continue
        this.collectPowerUp(powerUp, tank)
        break
      }
    }

    this.items = filter(this.items, (powerUp) => {
      if (powerUp.lifetime > 0) return true
      this.battle.scene.removePowerUp(powerUp.id)
      return false
    })
  }

  private collectPowerUp(powerUp: PowerUp, tank: Tank) {
    const player = this.battle.players.playerAt(tank.playerIndex)
    if (!player) return

    this.battle.scene.removePowerUp(powerUp.id)
    remove(this.items, (item) => item.id === powerUp.id)
    this.battle.audio.play('powerup_pick')

    player.score += POWER_UP_SCORE
    this.battle.players.checkLifeBonus(player)

    switch (powerUp.name) {
      case 'tank':
        player.lives += 1
        break
      case 'star':
        if (isMaxLevel(tank.level)) {
          player.score += STAR_PICKED_BY_ARMOR_TANK_SCORE
        } else {
          tank.level = nextTankLevel(tank.level)
          // Player tanks always have 1 HP; level only changes firepower.
        }
        break
      case 'grenade':
        this.detonateGrenade(player)
        break
      case 'timer':
        this.battle.spawner.freeze(BOT_FREEZE_DURATION)
        break
      case 'helmet':
        tank.helmetDuration = HELMET_DURATION
        break
      case 'shovel':
        this.battle.shovel.activateShovel()
        break
    }

    this.battle.players.updatePlayerHud(player)
  }

  private detonateGrenade(player: PlayerState) {
    for (const tank of [...this.battle.tanks]) {
      if (tank.side !== 'bot' || !tank.alive) continue
      // Grenade bypasses Hit, so carriers do not drop power-ups (reference).
      tank.withPowerUp = false
      this.battle.combat.killTank(tank, null, 'grenade', player)
    }
    this.battle.audio.play('explosion_2')
    this.battle.ui.battleHud.setEnemyCount(this.battle.enemiesLeft())
  }

  clearAllPowerUps() {
    for (const powerUp of this.items) {
      this.battle.scene.removePowerUp(powerUp.id)
    }
    this.items = []
  }
}
