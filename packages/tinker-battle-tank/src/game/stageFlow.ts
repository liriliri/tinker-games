import pluck from 'licia/pluck'
import sum from 'licia/sum'
import { t } from 'tinker-share/lib/i18n'
import { GAME_OVER_DELAY, STAGE_CLEAR_DELAY } from './constants'
import { Battlefield } from './levels/battlefield'
import { ENDLESS_STAGE_SELECT, generateRandomStage } from './levels/randomStage'
import {
  formatStageNumber,
  parseBotWave,
  STAGES,
  type StageDefinition,
} from './levels/stages'
import { emptyKills } from './tanks'
import type { GameOverReason, PlayerState } from './types'
import type { Battle } from './game'

/** How long the stage banner stays up before the fight starts. */
const STAGE_INTRO_DURATION = 1400

/** Stage progression: loading a map, clearing it and ending the run. */
export class StageFlow {
  private readonly battle: Battle

  constructor(battle: Battle) {
    this.battle = battle
  }

  teardownStage() {
    this.battle.scene.clearEntities()
    this.battle.tanks = []
    this.battle.combat.reset()
    this.battle.powerUps.reset()
    this.battle.spawner.clearBrains()
    this.battle.shovel.reset()
  }

  loadStage(index: number) {
    this.battle.endless = false
    this.battle.stageIndex = index
    this.beginStageLoad(STAGES[index], index + 1)
  }

  loadEndlessStage() {
    this.battle.endless = true
    this.battle.stageIndex = ENDLESS_STAGE_SELECT
    const seed =
      (this.battle.endlessSeed + this.battle.endlessRound * 0x9e3779b9) >>> 0
    const stage = generateRandomStage(seed, this.battle.endlessRound)
    this.beginStageLoad(stage, 0)
  }

  private beginStageLoad(stage: StageDefinition, displayStage: number) {
    // Cover first so teardown / rebuild never flash an empty deck.
    this.battle.ui.showCurtain(
      `${t('stage')} ${formatStageNumber(displayStage)}`,
      { instant: true },
    )
    this.teardownStage()

    this.battle.difficulty = stage.difficulty
    this.battle.currentMap = stage.map
    this.battle.field = Battlefield.fromStage(stage)
    this.battle.scene.buildTerrain(this.battle.field)
    this.battle.scene.setEagleAlive(true)
    this.battle.scene.reshuffleWetGround()

    this.battle.spawner.setWave(parseBotWave(stage.bots))
    this.battle.spawner.resetTimers()
    this.battle.shovel.reset()

    for (const player of this.battle.players.all()) {
      player.kills = emptyKills()
      player.respawnTimer = 0
      player.isSpawning = false
      this.battle.players.spawnPlayer(player)
    }

    // Reference fills the field up to the concurrent bot cap at stage start.
    this.battle.spawner.beginWave()
    this.battle.ui.battleHud.setStage(displayStage)
    this.battle.ui.battleHud.setEnemyCount(
      this.battle.spawner.remainingBotsCount(),
    )

    this.battle.phase = 'stage-intro'
    this.battle.phaseTimer = STAGE_INTRO_DURATION
    this.battle.audio.stop('tank_move')
    this.battle.audio.play('stage_start')
  }

  beginStage() {
    this.battle.phase = 'playing'
    this.battle.ui.battleHud.show()
    this.battle.ui.battleHud.setEnemyCount(
      this.battle.spawner.remainingBotsCount(),
    )
    this.battle.ui.hideCurtain()
  }

  checkStageEnd() {
    const botsLeft = this.battle.enemiesLeft()
    this.battle.ui.battleHud.setEnemyCount(botsLeft)

    if (botsLeft === 0) {
      this.beginStageClearDelay()
      return
    }

    this.endIfAllPlayersDefeated()
  }

  endIfAllPlayersDefeated() {
    if (
      !this.battle.players
        .all()
        .every((player) => this.isPlayerDefeated(player))
    ) {
      return false
    }
    this.endGame('dead')
    return true
  }

  isPlayerDefeated(player: PlayerState) {
    if (player.lives > 0) return false
    if (player.isSpawning || player.respawnTimer > 0) return false
    const tank = this.battle.tanks.find(
      (item) => item.id === player.activeTankId,
    )
    return !tank || !tank.alive
  }

  /** Let the last explosion play before showing the tally. */
  beginStageClearDelay() {
    this.battle.phase = 'stage-clear-delay'
    this.battle.phaseTimer = STAGE_CLEAR_DELAY
    this.battle.audio.stop('tank_move')
  }

  /** Carry living tanks' levels into the next stage without spending a life. */
  reservePlayersForNextStage() {
    for (const player of this.battle.players.all()) {
      const tank = this.battle.tanks.find(
        (item) => item.id === player.activeTankId,
      )
      if (tank && tank.alive) {
        player.reservedLevel = tank.level
        tank.alive = false
        tank.moving = false
        this.battle.scene.removeTank(tank.id)
        player.activeTankId = -1
      }
    }
  }

  advanceStage() {
    this.battle.scene.hideStatistics()
    if (this.battle.endless) {
      this.battle.endlessRound += 1
      this.battle.ui.hideOverlay({ revealCanvas: false })
      this.battle.ui.battleHud.hide()
      this.loadEndlessStage()
      this.battle.ui.revealCanvas()
      return
    }
    if (this.battle.stageIndex + 1 >= STAGES.length) {
      this.battle.ui.hideOverlay()
      this.endGame('victory')
      return
    }
    this.battle.ui.hideOverlay({ revealCanvas: false })
    this.battle.ui.battleHud.hide()
    this.loadStage(this.battle.stageIndex + 1)
    this.battle.ui.revealCanvas()
  }

  endGame(reason: GameOverReason) {
    if (this.battle.phase === 'game-over') return
    this.battle.phase = 'game-over'
    this.battle.phaseTimer = GAME_OVER_DELAY
    this.battle.gameOverReason = reason
    this.battle.gameOverShown = false
    this.battle.audio.stop('tank_move')
    this.battle.audio.play('game_over')
  }

  showGameOver() {
    if (this.battle.gameOverShown) return
    this.battle.gameOverShown = true
    this.battle.input.setEnabled(false)
    const total = sum(...pluck(this.battle.players.all(), 'score'))
    this.battle.ui.showGameOver(this.battle.gameOverReason, total)
  }
}
