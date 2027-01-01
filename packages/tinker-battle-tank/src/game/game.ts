import type { WebGPURenderer } from 'three/webgpu'
import clamp from 'licia/clamp'
import filter from 'licia/filter'
import type { BattleTextures } from './rendering/textures'
import { AudioManager } from '../lib/audio'
import { t } from 'tinker-share/lib/i18n'
import { GameInput } from '../lib/input'
import type { GameUI } from '../ui/gameUI'
import { StatisticsAnimator, type StatisticsInput } from '../ui/statistics'
import { Combat } from './combat'
import { Movement } from './movement'
import { Players } from './players'
import { PowerUps } from './powerups'
import { Shovel } from './shovel'
import { Spawner } from './spawning'
import { StageFlow } from './stageFlow'
import { Battlefield } from './levels/battlefield'
import { campaignIndexFromSelect, isEndlessSelect } from './levels/randomStage'
import {
  formatStageNumber,
  STAGES,
  type StageDefinition,
} from './levels/stages'
import type { GameOverReason, Tank } from './types'
import { BattleScene } from './rendering/scene'

type Phase =
  | 'menu'
  | 'stage-intro'
  | 'playing'
  | 'stage-clear-delay'
  | 'stage-clear'
  | 'game-over'
  | 'paused'

/**
 * One running match: it holds what both sides of the fight share — terrain,
 * tanks, the clock — and owns the rule systems that act on it.
 */
export class Battle {
  readonly scene: BattleScene
  readonly audio: AudioManager
  readonly ui: GameUI
  readonly input: GameInput

  readonly combat: Combat
  readonly movement: Movement
  readonly players: Players
  readonly powerUps: PowerUps
  readonly shovel: Shovel
  readonly spawner: Spawner
  readonly stageFlow: StageFlow

  field = new Battlefield()
  tanks: Tank[] = []
  clock = 0
  nextId = 1
  playerCount: 1 | 2 = 1
  difficulty: StageDefinition['difficulty'] = 1

  phase: Phase = 'menu'
  phaseTimer = 0
  stageIndex = 0
  /** Menu select index (0 = endless 00) — restart returns here. */
  startStageIndex = 1
  endless = false
  endlessRound = 0
  endlessSeed = 0
  currentMap: string[] = []
  gameOverReason: GameOverReason = 'dead'
  gameOverShown = false

  constructor(
    scene: BattleScene,
    audio: AudioManager,
    ui: GameUI,
    input: GameInput,
  ) {
    this.scene = scene
    this.audio = audio
    this.ui = ui
    this.input = input
    this.combat = new Combat(this)
    this.movement = new Movement(this)
    this.players = new Players(this)
    this.powerUps = new PowerUps(this)
    this.shovel = new Shovel(this)
    this.spawner = new Spawner(this)
    this.stageFlow = new StageFlow(this)
  }

  /** Enemies still queued to appear plus the ones already on the field. */
  enemiesLeft() {
    return this.spawner.remainingBotsCount() + this.countAliveBots()
  }

  private countAliveBots() {
    return filter(this.tanks, (tank) => tank.side === 'bot' && tank.alive)
      .length
  }
}

/**
 * The app shell: it owns the canvas, the menu and the frame loop, and hands
 * the fight itself to a `Battle`.
 */
export class Game {
  private readonly battle: Battle
  private readonly statsAnimator = new StatisticsAnimator()

  private lastFrame = 0

  constructor(
    canvas: HTMLCanvasElement,
    renderer: WebGPURenderer,
    ui: GameUI,
    textures: BattleTextures,
  ) {
    const scene = new BattleScene(canvas, renderer, textures)
    const input = new GameInput()
    const audio = new AudioManager()
    this.battle = new Battle(scene, audio, ui, input)

    ui.on('start', (count: 1 | 2, stageIndex: number) =>
      this.startGame(count, stageIndex),
    )
    ui.on('restart', () =>
      this.startGame(this.battle.playerCount, this.battle.startStageIndex),
    )
    ui.on('menu', () => this.toMenu())
    ui.on('resume', () => this.resume())
    input.setInputModeListener((touch) => ui.setTouchControls(touch))

    ui.showMenu()
  }

  get renderer() {
    return this.battle.scene.renderer
  }

  get scene() {
    return this.battle.scene.scene
  }

  start() {
    this.lastFrame = performance.now()
    void this.renderer.setAnimationLoop(this.loop)
  }

  debugState() {
    const battle = this.battle
    return {
      phase: battle.phase,
      stage: battle.endless ? 0 : battle.stageIndex + 1,
      endless: battle.endless,
      endlessRound: battle.endlessRound,
      mapRows: battle.currentMap,
      enemiesLeft: battle.enemiesLeft(),
      bullets: battle.combat.bulletCount(),
      powerUps: battle.powerUps.list().map((powerUp) => powerUp.name),
      players: battle.players.all().map((player) => ({
        lives: player.lives,
        score: player.score,
        level:
          battle.tanks.find((tank) => tank.id === player.activeTankId)?.level ??
          'basic',
      })),
      tanks: battle.tanks.map((tank) => ({
        id: tank.id,
        side: tank.side,
        x: Number(tank.x.toFixed(2)),
        y: Number(tank.y.toFixed(2)),
        direction: tank.direction,
        hp: tank.hp,
        level: tank.level,
        alive: tank.alive,
        spawn: Number(tank.spawnProgress.toFixed(2)),
      })),
    }
  }

  // ---------------------------------------------------------------- lifecycle

  private startGame(playerCount: 1 | 2, stageSelect = 1) {
    const battle = this.battle
    battle.playerCount = playerCount
    const select = clamp(stageSelect, 0, STAGES.length)
    battle.startStageIndex = select
    battle.endless = isEndlessSelect(select)
    battle.endlessRound = 0
    battle.endlessSeed = (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0
    battle.players.reset(playerCount)
    battle.ui.battleHud.setPlayerCount(playerCount)
    battle.input.createTouchControls()
    battle.input.setEnabled(true)
    battle.scene.setViewZoom(1)

    // Curtain first — keep the canvas hidden until terrain exists under it.
    battle.ui.battleHud.hide()
    battle.ui.hideOverlay({ revealCanvas: false })
    if (battle.endless) battle.stageFlow.loadEndlessStage()
    else battle.stageFlow.loadStage(campaignIndexFromSelect(select))
    battle.ui.revealCanvas()
  }

  private toMenu() {
    const battle = this.battle
    battle.phase = 'menu'
    battle.audio.stop('tank_move')
    battle.input.setEnabled(false)
    battle.input.removeTouchControls()
    battle.scene.hideStatistics()
    battle.stageFlow.teardownStage()
    battle.scene.setViewZoom(1)
    battle.ui.battleHud.hide()
    battle.ui.hideCurtain()
    battle.ui.showMenu()
  }

  private beginStatistics(input: StatisticsInput) {
    this.statsAnimator.start(input)
    this.battle.scene.showStatistics()
    this.syncStatisticsFrame()
  }

  private syncStatisticsFrame() {
    this.battle.scene.setStatisticsFrame(
      this.statsAnimator.toFrame({
        stage: t('stage'),
        player1: t('player1'),
        player2: t('player2'),
        pts: t('pts'),
        total: t('total'),
      }),
    )
  }

  private resume() {
    if (this.battle.phase !== 'paused') return
    this.battle.phase = 'playing'
    this.battle.ui.hideOverlay()
    this.battle.audio.play('pause')
  }

  private pause() {
    if (this.battle.phase !== 'playing') return
    this.battle.phase = 'paused'
    this.battle.ui.showPause()
    this.battle.audio.stopLoop('tank_move')
    this.battle.audio.play('pause')
  }

  // ------------------------------------------------------------------- update

  private loop = (now: number) => {
    const battle = this.battle
    const dt = clamp(now - this.lastFrame, 0, 60)
    this.lastFrame = now
    battle.clock += dt

    battle.input.pollInputMode()

    if (battle.input.consumePauseRequest()) {
      if (battle.phase === 'playing') this.pause()
      else if (battle.phase === 'paused') this.resume()
    }

    this.update(dt)
    this.renderer.info.reset()
    // Skip rendering the empty battlefield under the solid menu.
    if (battle.phase !== 'menu') battle.scene.render(dt, battle.clock)
  }

  private update(dt: number) {
    const battle = this.battle
    switch (battle.phase) {
      case 'menu':
        battle.ui.updateMenu()
        break
      case 'stage-intro':
        battle.phaseTimer -= dt
        if (battle.phaseTimer <= 0) battle.stageFlow.beginStage()
        break
      case 'playing':
        this.updatePlaying(dt)
        break
      case 'stage-clear-delay':
        battle.phaseTimer -= dt
        if (this.updateStageClearDelay(dt)) this.beginStageClear()
        break
      case 'stage-clear': {
        const done = this.statsAnimator.update(dt)
        if (this.statsAnimator.consumeTick()) battle.audio.play('statistics')
        this.syncStatisticsFrame()
        if (done) battle.stageFlow.advanceStage()
        break
      }
      case 'game-over':
        battle.phaseTimer -= dt
        if (battle.phaseTimer <= 0) battle.stageFlow.showGameOver()
        battle.ui.updateMenu()
        break
      case 'paused':
        battle.ui.updateMenu()
        break
      default:
        break
    }

    // Keep the visuals in sync even while paused or in menus.
    for (const tank of battle.tanks) {
      battle.scene.updateTank(tank, battle.clock)
    }
    for (const powerUp of battle.powerUps.list()) {
      battle.scene.updatePowerUp(powerUp, battle.clock / 1000)
    }
  }

  private updatePlaying(dt: number) {
    this.updateField(dt)
    this.battle.stageFlow.checkStageEnd()
  }

  /**
   * Everything that keeps the battlefield alive.
   *
   * The bots only think while the fight is on: once the stage is
   * cleared the players keep driving, the shells keep flying and the
   * power-ups keep ticking until the tally takes over.
   */
  private updateField(dt: number) {
    const battle = this.battle
    battle.shovel.updateShovel(dt)
    battle.combat.updateTankTimers(dt)
    battle.players.updatePlayers(dt)
    if (battle.phase === 'playing') battle.spawner.updateBots(dt)
    this.syncTankMoveSound()
    battle.spawner.updateSpawning(dt)
    battle.combat.updateBullets(dt)
    battle.powerUps.updatePowerUps(dt)
  }

  /** Loop track rumble while any living tank drives; quieter for enemies only. */
  private syncTankMoveSound() {
    const battle = this.battle
    let playerMoving = false
    let enemyMoving = false
    for (const tank of battle.tanks) {
      if (!tank.alive || !tank.moving || tank.spawnProgress < 1) continue
      if (tank.side === 'bot') enemyMoving = true
      else playerMoving = true
    }
    if (playerMoving) battle.audio.playLoop('tank_move', 1)
    else if (enemyMoving) battle.audio.playLoop('tank_move', 0.35)
    // Fade out instead of cutting: a tank that stops for a frame must not
    // restart the rumble from the top of the sample.
    else battle.audio.stopLoop('tank_move')
  }

  /** Keep the field interactive so players can pick up items before the tally. */
  private updateStageClearDelay(dt: number) {
    this.updateField(dt)

    return (
      !this.battle.stageFlow.endIfAllPlayersDefeated() &&
      this.battle.phaseTimer <= 0
    )
  }

  private beginStageClear() {
    const battle = this.battle
    battle.stageFlow.reservePlayersForNextStage()
    battle.phase = 'stage-clear'
    // The player may still have been driving during the delay — cut the
    // rumble before the tally takes over the screen.
    battle.audio.stop('tank_move')
    const stageLabel = battle.endless
      ? formatStageNumber(0)
      : formatStageNumber(battle.stageIndex + 1)
    battle.ui.battleHud.hide()
    battle.ui.hideOverlay({ revealCanvas: true })
    this.beginStatistics({
      stageLabel,
      players: battle.players.all().map((player) => ({
        score: player.score,
        kills: { ...player.kills },
      })),
    })
  }
}
