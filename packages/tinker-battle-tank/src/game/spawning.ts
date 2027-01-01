import clamp from 'licia/clamp'
import contain from 'licia/contain'
import filter from 'licia/filter'
import map from 'licia/map'
import sample from 'licia/sample'
import some from 'licia/some'
import {
  AI_SPAWN_SPEED,
  BOT_SPAWN_X,
  BOT_SPAWN_Y,
  MAX_BOTS_MULTI,
  MAX_BOTS_SINGLE,
  POWER_UP_TANK_INDEXES,
  SPAWN_FLICKER_DURATION,
} from './constants'
import { BotBrain, type AiContext } from './ai'
import { tankRect } from './levels/battlefield'
import { tankHp, type TankLevel } from './tanks'
import type { Tank } from './types'
import { testCollide } from '../lib/util'
import type { Battle } from './game'

/** Reference counts power-up tanks from the start of the wave (0-based). */
const TOTAL_BOTS_PER_STAGE = 20

/** Enemy tanks: the wave, their brains and when they materialise. */
export class Spawner {
  private readonly battle: Battle
  private readonly botBrains = new Map<number, BotBrain>()
  private remainingBots: TankLevel[] = []
  private pendingSpawns = 0
  private botSpawnTimer = 0
  private botFrozenTimer = 0

  constructor(battle: Battle) {
    this.battle = battle
  }

  setWave(levels: TankLevel[]) {
    this.remainingBots = levels
  }

  remainingBotsCount() {
    return this.remainingBots.length
  }

  /** Open the wave: fill the field up to the concurrent bot cap. */
  beginWave() {
    this.pendingSpawns = clamp(this.remainingBots.length, 0, this.maxBotCount())
  }

  clearBrains() {
    this.botBrains.clear()
  }

  /** A new stage starts with no bot frozen and none waiting to appear. */
  resetTimers() {
    this.botSpawnTimer = 0
    this.botFrozenTimer = 0
  }

  /** True while the timer power-up keeps the bots from moving or firing. */
  isFrozen() {
    return this.botFrozenTimer > 0
  }

  freeze(duration: number) {
    this.botFrozenTimer = duration
  }

  forgetBot(tankId: number) {
    this.botBrains.delete(tankId)
  }

  /** A dead bot frees a slot: queue the next one and refresh the counter. */
  onBotKilled() {
    if (this.remainingBots.length > 0) this.pendingSpawns += 1
    this.battle.ui.battleHud.setEnemyCount(this.battle.enemiesLeft())
  }

  updateBots(dt: number) {
    if (this.botFrozenTimer > 0) {
      this.botFrozenTimer -= dt
      if (this.botFrozenTimer < 0) this.botFrozenTimer = 0
    }

    const frozen = this.botFrozenTimer > 0
    const context: AiContext = {
      field: this.battle.field,
      tanks: this.battle.tanks,
      bullets: this.battle.combat.bullets,
    }

    for (const tank of this.battle.tanks) {
      if (tank.side !== 'bot' || !tank.alive) continue
      if (tank.spawnProgress < 1) continue

      // Timer power-up freezes both movement and firing.
      if (frozen) {
        tank.moving = false
        continue
      }

      const brain = this.botBrains.get(tank.id)
      if (!brain) continue

      const command = brain.update(dt, context)
      this.battle.movement.moveTank(tank, dt, command.direction)
      if (command.fire) this.battle.combat.tryFire(tank)
    }
  }

  private maxBotCount() {
    return this.battle.playerCount === 2 ? MAX_BOTS_MULTI : MAX_BOTS_SINGLE
  }

  private botSpawnDuration() {
    const speed = AI_SPAWN_SPEED[this.battle.difficulty] ?? 1
    return SPAWN_FLICKER_DURATION / speed
  }

  updateSpawning(dt: number) {
    for (const tank of this.battle.tanks) {
      if (tank.spawnProgress < 1) {
        const duration =
          tank.side === 'bot' ? this.botSpawnDuration() : SPAWN_FLICKER_DURATION
        tank.spawnProgress = clamp(tank.spawnProgress + dt / duration, 0, 1)
        if (tank.spawnProgress >= 1 && tank.side === 'player') {
          const player = this.battle.players.playerAt(tank.playerIndex)
          if (player) player.isSpawning = false
        }
      }
    }

    if (this.pendingSpawns <= 0 || this.remainingBots.length === 0) return

    // Only one enemy materialises at a time.
    const spawning = some(
      this.battle.tanks,
      (t) => t.side === 'bot' && t.spawnProgress < 1,
    )
    if (spawning) return

    this.botSpawnTimer -= dt
    if (this.botSpawnTimer > 0) return

    const position = this.findSpawnPosition()
    if (!position) {
      this.botSpawnTimer = 200
      return
    }

    this.botSpawnTimer = 0
    this.spawnBot(position)
  }

  private findSpawnPosition() {
    const options = map(BOT_SPAWN_X, (x) => ({ x, y: BOT_SPAWN_Y }))
    const free = filter(options, (option) => {
      const rect = tankRect(option.x, option.y)
      return !some(
        this.battle.tanks,
        (tank) => tank.alive && testCollide(tankRect(tank.x, tank.y), rect),
      )
    })
    if (free.length === 0) return null
    return sample(free, 1)[0]
  }

  private spawnBot(position: { x: number; y: number }) {
    const level = this.remainingBots.shift()!
    const index = TOTAL_BOTS_PER_STAGE - this.remainingBots.length - 1
    const withPowerUp = contain(POWER_UP_TANK_INDEXES, index)

    // Spawning a power-up carrier clears any power-up still on the field.
    if (withPowerUp) {
      this.battle.powerUps.clearAllPowerUps()
    }

    const tank: Tank = {
      id: this.battle.nextId++,
      side: 'bot',
      playerIndex: -1,
      level,
      hp: tankHp(level),
      x: position.x,
      y: position.y,
      direction: 'down',
      moving: false,
      slide: 0,
      cooldown: 0,
      frozenTimeout: 0,
      helmetDuration: 0,
      withPowerUp,
      alive: true,
      reservedX: position.x,
      reservedY: position.y,
      spawnProgress: 0,
      visible: true,
    }
    this.battle.tanks.push(tank)
    this.botBrains.set(tank.id, new BotBrain(tank))
    this.battle.scene.addTank(tank)
    this.pendingSpawns = Math.max(0, this.pendingSpawns - 1)
    this.battle.ui.battleHud.setEnemyCount(this.battle.enemiesLeft())
  }
}
