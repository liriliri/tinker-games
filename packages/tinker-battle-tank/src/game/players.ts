import {
  LIFE_BONUS_SCORE,
  PLAYER_SPAWNS,
  PLAYER_START_LIVES,
  SPAWN_HELMET_DURATION,
} from './constants'
import type { PlayerState, Tank } from './types'
import { emptyKills, type TankLevel } from './tanks'
import type { Battle } from './game'

/** The human players: their lives, their tanks and what they press. */
export class Players {
  private readonly battle: Battle
  private states: PlayerState[] = []

  constructor(battle: Battle) {
    this.battle = battle
  }

  all() {
    return this.states
  }

  playerAt(index: number): PlayerState | undefined {
    return this.states[index]
  }

  /** Every LIFE_BONUS_SCORE points earns one extra life. */
  checkLifeBonus(player: PlayerState) {
    const milestones = Math.floor(player.score / LIFE_BONUS_SCORE)
    while (player.lifeBonusMilestones < milestones) {
      player.lifeBonusMilestones += 1
      player.lives += 1
    }
  }

  updatePlayerHud(player: PlayerState) {
    this.battle.ui.battleHud.setPlayerStats(player.index, {
      lives: player.lives,
      score: player.score,
    })
  }

  reset(playerCount: 1 | 2) {
    this.states = []
    for (let index = 0; index < playerCount; index += 1) {
      this.states.push({
        index: index as 0 | 1,
        lives: PLAYER_START_LIVES,
        score: 0,
        kills: emptyKills(),
        activeTankId: -1,
        respawnTimer: 0,
        isSpawning: false,
        reservedLevel: null,
        lifeBonusMilestones: 0,
      })
    }
  }

  updatePlayers(dt: number) {
    for (const player of this.states) {
      const tank = this.battle.tanks.find((t) => t.id === player.activeTankId)
      if (!tank || !tank.alive) {
        if (player.respawnTimer > 0) {
          player.respawnTimer -= dt
          if (player.respawnTimer <= 0) {
            this.spawnPlayer(player)
          }
        } else if (
          this.battle.playerCount === 2 &&
          player.lives === 0 &&
          !player.isSpawning
        ) {
          // Reference: a defeated player can borrow a life by pressing fire.
          const input = this.battle.input.getInput(player.index)
          if (input.fire) this.tryBorrowLife(player)
        }
        continue
      }

      const input = this.battle.input.getInput(player.index)
      this.battle.movement.moveTank(tank, dt, input.direction)
      if (input.fire) this.battle.combat.tryFire(tank)
    }
  }

  private tryBorrowLife(player: PlayerState) {
    const lender = this.states.find(
      (other) => other.index !== player.index && other.lives > 0,
    )
    if (!lender) return
    lender.lives -= 1
    player.lives += 1
    this.updatePlayerHud(lender)
    this.spawnPlayer(player)
  }

  /**
   * Spawns a player tank. Life is spent here (not on death), matching the
   * reference. A reserved level from a cleared stage is reused without cost.
   */
  spawnPlayer(player: PlayerState) {
    if (player.isSpawning) return

    let level: TankLevel = 'basic'
    let consumeLife = true
    if (player.reservedLevel) {
      level = player.reservedLevel
      player.reservedLevel = null
      consumeLife = false
    } else if (player.lives > 0) {
      level = 'basic'
    } else {
      return
    }

    if (consumeLife) {
      player.lives -= 1
    }

    const spawn = PLAYER_SPAWNS[player.index]
    const tank: Tank = {
      id: this.battle.nextId++,
      side: 'player',
      playerIndex: player.index,
      level,
      hp: 1,
      x: spawn.x,
      y: spawn.y,
      direction: 'up',
      moving: false,
      slide: 0,
      cooldown: 0,
      frozenTimeout: 0,
      helmetDuration: SPAWN_HELMET_DURATION,
      withPowerUp: false,
      alive: true,
      reservedX: spawn.x,
      reservedY: spawn.y,
      spawnProgress: 0,
      visible: true,
    }
    player.activeTankId = tank.id
    player.isSpawning = true
    this.battle.tanks.push(tank)
    this.battle.scene.addTank(tank)
    this.updatePlayerHud(player)
  }
}
