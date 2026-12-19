import Phaser from 'phaser'
import clamp from 'licia/clamp'
import { gamepads } from 'tinker-share/lib/gamepad'
import { Announcer } from '../gameObjects/Announcer'
import { Backdrop } from '../gameObjects/Backdrop'
import { BoardView } from '../gameObjects/BoardView'
import { HudPanel } from '../gameObjects/HudPanel'
import { NextQueue } from '../gameObjects/NextQueue'
import { PieceBox } from '../gameObjects/PieceBox'
import { StarRow } from '../gameObjects/StarRow'
import { Player, type ClearEvent } from '../game/player'
import { ROUNDS_TO_WIN, VersusMatch } from '../game/versus'
import { pieceCells } from '../game/tetromino'
import {
  NEXT_COUNT,
  SOLO_LINES_PER_LEVEL,
  SOLO_MAX_LEVEL,
} from '../game/constants'
import {
  BOARD_FRAME_THICKNESS,
  BOARD_PIXEL_HEIGHT,
  BOARD_PIXEL_WIDTH,
  BOARD_TOP,
  DESIGN_HEIGHT,
  DESIGN_WIDTH,
  HEADER_TOP,
  HOLD_BOX_SIZE,
  NEXT_BOX_WIDTH,
  playerLayouts,
  type PlayerLayout,
} from '../lib/layout'
import { pauseBgm, playSound, startBgm, stopBgm } from '../lib/audio'
import { t, tf } from 'tinker-share/lib/i18n'
import {
  bindGamepad,
  bindMenuGamepad,
  bindMenuKeys,
  bindPlayerKeys,
  LEFT_HAND_BINDINGS,
  P1_BINDINGS,
  RIGHT_HAND_BINDINGS,
  type GamepadBinding,
  type KeyBinding,
  type PlayerKeyBinding,
} from '../lib/input'
import { getStorage } from '../lib/storage'
import {
  RELAYOUT_EVENT,
  centerDesignArea,
  getVisibleArea,
  s,
} from '../lib/scale'
import { COLORS, TEXT_COLORS } from '../ui/constants'
import { createButton, type Button } from '../ui/createButton'
import { createPanel } from '../ui/createPanel'
import { addSceneText, addSharpText } from '../ui/sharpText'
import { SCENE_MENU } from './MenuScene'

export const SCENE_GAME = 'Game'

/** Overlay dialog metrics, in design pixels. */
const OVERLAY_WIDTH = 460
const OVERLAY_PADDING = 34
const OVERLAY_TITLE_HEIGHT = 52
const OVERLAY_TITLE_GAP = 18
const OVERLAY_STATS_HEIGHT = 46
const OVERLAY_STATS_SPACING = 150
const OVERLAY_COLUMN_GAP = 26
const OVERLAY_BUTTON_HEIGHT = 46
const OVERLAY_BUTTON_GAP = 16
/** Distance from the middle line to the win stars beside the round counter. */
const STAR_ROW_GAP = 40

export type GameMode = 'solo' | 'versus'

interface Slot {
  player: Player
  board: BoardView
  hold: PieceBox
  next: NextQueue
  hud: HudPanel
  announcer: Announcer
  badge: Phaser.GameObjects.Text
}

interface OverlayButton {
  label: string
  color: number
  onClick: () => void
}

interface OverlayStat {
  label: string
  value: string
}

interface OverlayState {
  title: string
  /** Optional score read-out, one column per number. */
  stats?: OverlayStat[]
  buttons: OverlayButton[]
}

function randomSeed(): number {
  return Math.floor(Math.random() * 0xffffffff)
}

export class GameScene extends Phaser.Scene {
  private mode: GameMode = 'solo'
  private slots: Slot[] = []
  private match: VersusMatch | null = null
  private soloPlayer: Player | null = null
  private paused = false
  private finished = false
  private backdrop: Backdrop | null = null
  private roundText: Phaser.GameObjects.Text | null = null
  private starRows: StarRow[] = []
  private headerObjects: Phaser.GameObjects.GameObject[] = []
  private overlayObjects: Phaser.GameObjects.GameObject[] = []
  private overlayState: OverlayState | null = null
  private overlayButtons: Button[] = []
  private overlayFocus = 0
  private gamepadConnected = false
  private secondaryHint: Phaser.GameObjects.Text | null = null
  private menuKeyBinding: PlayerKeyBinding | null = null
  private keyBindings: PlayerKeyBinding[] = []
  private padBindings: GamepadBinding[] = []

  constructor() {
    super(SCENE_GAME)
  }

  create(data: { mode?: GameMode }): void {
    this.mode = data?.mode === 'versus' ? 'versus' : 'solo'
    // Phaser reuses the scene instance, so a run that was paused or already
    // finished would otherwise leave the next game frozen.
    this.paused = false
    this.finished = false
    this.clearOverlay()
    this.cameras.main.setBackgroundColor(COLORS.background)
    startBgm()

    this.gamepadConnected = gamepads.total > 0
    gamepads.on('connected', this.onGamepadChange, this)
    gamepads.on('disconnected', this.onGamepadChange, this)

    this.setupGame()
    this.buildView()

    this.events.on(RELAYOUT_EVENT, this.relayout, this)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this)
  }

  update(_time: number, delta: number): void {
    this.backdrop?.update(delta)
    if (this.paused || this.finished) return
    const dt = clamp(delta / 1000, 0, 0.05)

    if (this.mode === 'versus' && this.match) {
      this.match.update(dt)
      this.slots.forEach((slot) => this.syncSlot(slot))
      if (this.roundText) {
        this.roundText.setText(t('round') + ' ' + this.match.round)
      }
      this.starRows[0]?.setWins(this.match.wins[0])
      this.starRows[1]?.setWins(this.match.wins[1])
    } else if (this.slots[0]) {
      this.slots[0].player.update(dt)
      this.syncSlot(this.slots[0])
    }
  }

  /** Creates the match state once; the view around it is rebuilt on resize. */
  private setupGame(): void {
    if (this.mode === 'versus') {
      this.match = new VersusMatch(randomSeed())
      this.bindMatchEvents(this.match)
      this.match.players.forEach((player, index) =>
        this.chainClear(player, index),
      )
      // The two boards are mirrored on the screen, so the left one takes
      // the keys under the left hand and the right one the keys under the
      // right hand. Each player then drives the board next to them.
      this.bindKeys(0, LEFT_HAND_BINDINGS)
      this.bindKeys(1, RIGHT_HAND_BINDINGS)
      this.bindPad(0)
      this.bindPad(1)
      this.bindOverlayPad(0)
      this.bindOverlayPad(1)
    } else {
      const player = new Player({
        seed: randomSeed(),
        linesPerLevel: SOLO_LINES_PER_LEVEL,
        maxLevel: SOLO_MAX_LEVEL,
      })
      this.soloPlayer = player
      player.events.onLost = () => this.handleGameOver(player)
      this.chainClear(player, 0)
      this.bindKeys(0, P1_BINDINGS)
      this.bindPad(0)
      this.bindOverlayPad(0)
    }

    this.menuKeyBinding = bindMenuKeys(this, {
      onBack: () => this.togglePause(),
      onPause: () => this.togglePause(),
    })
  }

  private buildView(): void {
    this.destroyView()
    centerDesignArea(this)
    this.backdrop = new Backdrop(this, { variant: 'game' })

    const layouts = playerLayouts(this.mode === 'versus' ? 2 : 1)
    const players =
      this.mode === 'versus'
        ? [this.match!.players[0], this.match!.players[1]]
        : [this.soloPlayer!]
    this.slots = players.map((player, index) =>
      this.buildSlot(player, layouts[index]),
    )

    if (this.mode === 'versus') {
      this.buildVersusHeader()
    }

    this.buildControlHints(layouts)
  }

  private destroyView(): void {
    for (const slot of this.slots) {
      slot.board.destroy()
      slot.hold.destroy()
      slot.next.destroy()
      slot.hud.destroy()
      slot.announcer.destroy()
      slot.badge.destroy()
    }
    this.slots = []
    for (const object of this.headerObjects) object.destroy()
    this.headerObjects = []
    this.secondaryHint = null
    this.roundText = null
    for (const row of this.starRows) row.destroy()
    this.starRows = []
    this.backdrop?.destroy()
    this.backdrop = null
  }

  /** Each side owns a colour: it frames the board and tints its side boxes. */
  private accent(index: number): number {
    if (this.mode !== 'versus') return COLORS.player1
    return index === 0 ? COLORS.player1 : COLORS.player2
  }

  private buildSlot(player: Player, layout: PlayerLayout): Slot {
    const accent = this.accent(layout.index)
    const board = new BoardView(this, {
      x: layout.boardX,
      y: BOARD_TOP,
      frameColor: accent,
    })
    board.setBoard(player.board)

    // The preview boxes line up with the board frame, so the whole block
    // reads as one row instead of three floating panels.
    const boxTop = BOARD_TOP - BOARD_FRAME_THICKNESS

    const hold = new PieceBox(this, {
      x: layout.holdX,
      y: boxTop,
      width: HOLD_BOX_SIZE,
      height: HOLD_BOX_SIZE,
      label: t('hold'),
    })

    const next = new NextQueue(this, {
      x: layout.nextX,
      y: boxTop,
      width: NEXT_BOX_WIDTH,
      count: NEXT_COUNT,
      label: t('next'),
    })

    const hud = new HudPanel(this, {
      x: layout.boardX,
      y: HEADER_TOP,
      width: BOARD_PIXEL_WIDTH,
      height: 46,
      accent,
    })
    hud.setLabels({ score: t('score'), lines: t('lines'), level: t('level') })

    const announcer = new Announcer(this, {
      x: layout.boardX + BOARD_PIXEL_WIDTH / 2,
      y: BOARD_TOP + 120,
    })

    const badge = addSharpText(
      this,
      s(layout.holdX),
      s(boxTop + HOLD_BOX_SIZE + 18),
      '',
      11,
      {
        color: TEXT_COLORS.danger,
        fontStyle: 'bold',
        stroke: TEXT_COLORS.outline,
        strokeThickness: s(3),
      },
    ).setOrigin(0, 0.5)

    return { player, board, hold, next, hud, announcer, badge }
  }

  /** Header text that has to follow the render scale, so it is tracked. */
  private headerText(
    x: number,
    y: number,
    content: string,
    size: number,
    style: Phaser.Types.GameObjects.Text.TextStyle,
    originX = 0.5,
  ): Phaser.GameObjects.Text {
    return addSceneText(
      this,
      this.headerObjects,
      x,
      y,
      content,
      size,
      {
        fontStyle: 'bold',
        stroke: TEXT_COLORS.onSkyOutline,
        strokeThickness: s(3),
        ...style,
      },
      originX,
    )
  }

  /**
   * The key hints sit under the block of the player they belong to, where
   * the eyes already are, instead of on the menu where they are in the way.
   */
  private buildControlHints(layouts: PlayerLayout[]): void {
    const hintY = BOARD_TOP + BOARD_PIXEL_HEIGHT + 28
    const center = (layout: PlayerLayout) =>
      (layout.holdX + layout.nextX + NEXT_BOX_WIDTH) / 2

    if (this.mode === 'versus') {
      this.hintText(center(layouts[0]), hintY, t('controlP1'), 11)
      this.hintText(center(layouts[1]), hintY, t('controlP2'), 11)
    } else {
      this.hintText(center(layouts[0]), hintY, t('controlSolo'), 11)
    }

    // The controller line only appears when a pad is plugged in.
    this.secondaryHint = this.hintText(
      DESIGN_WIDTH / 2,
      hintY + 16,
      t('gamepadHint'),
      10,
    )
    this.secondaryHint.setVisible(this.gamepadConnected)
  }

  /** A small label that follows the render scale, so it is tracked. */
  private hintText(
    x: number,
    y: number,
    content: string,
    size: number,
  ): Phaser.GameObjects.Text {
    return this.headerText(x, y, content, size, {
      color: TEXT_COLORS.onSky,
      strokeThickness: s(2),
    })
  }

  private buildVersusHeader(): void {
    // No player names above the boards: the frame colours and the key hints
    // under them already tell the two sides apart. Each side instead shows
    // the rounds it has won as stars, flanking the round counter.
    this.roundText = this.headerText(
      DESIGN_WIDTH / 2,
      HEADER_TOP + 14,
      '',
      12,
      {
        color: TEXT_COLORS.onSky,
      },
    )

    // The stars flank the round counter in the middle: the left row belongs
    // to player one, the right one to player two.
    this.starRows = [
      new StarRow(this, {
        x: DESIGN_WIDTH / 2 - STAR_ROW_GAP,
        y: HEADER_TOP + 14,
        count: ROUNDS_TO_WIN,
        align: 'right',
      }),
      new StarRow(this, {
        x: DESIGN_WIDTH / 2 + STAR_ROW_GAP,
        y: HEADER_TOP + 14,
        count: ROUNDS_TO_WIN,
        align: 'left',
      }),
    ]
  }

  private bindKeys(index: number, bindings: KeyBinding[]): void {
    this.keyBindings.push(
      bindPlayerKeys(this, bindings, {
        onPress: (action) => {
          const player = this.slots[index]?.player
          if (!player) return
          player.press(action)
        },
        onRelease: (action) => {
          this.slots[index]?.player.release(action)
        },
      }),
    )
  }

  /** The first controller drives player one, the second one player two. */
  private bindPad(index: number): void {
    this.padBindings.push(
      bindGamepad(this, index, {
        onPress: (action) => {
          // While an overlay is up it owns the controller.
          if (this.overlayState) return
          const player = this.slots[index]?.player
          if (!player) return
          player.press(action)
        },
        onRelease: (action) => {
          this.slots[index]?.player.release(action)
        },
        onPause: () => this.togglePause(),
      }),
    )
  }

  /** The overlay buttons follow the same focus rule as the menu buttons. */
  private bindOverlayPad(padIndex: number): void {
    this.padBindings.push(
      bindMenuGamepad(this, padIndex, {
        onNavigate: (direction) =>
          this.moveOverlayFocus(direction === 'up' ? -1 : 1),
        onConfirm: () => this.confirmOverlayFocus(),
        onBack: () => {
          // The right face button leaves the pause screen, the way the
          // cancel button does in the arcade game.
          if (this.paused) this.togglePause()
        },
      }),
    )
  }

  private moveOverlayFocus(delta: number): void {
    const count = this.overlayButtons.length
    if (count === 0) return
    this.overlayButtons[this.overlayFocus]?.setHighlighted(false)
    this.overlayFocus = (this.overlayFocus + delta + count) % count
    this.overlayButtons[this.overlayFocus]?.setHighlighted(true)
  }

  private confirmOverlayFocus(): void {
    this.overlayState?.buttons[this.overlayFocus]?.onClick()
  }

  private onGamepadChange(): void {
    this.gamepadConnected = gamepads.total > 0
    this.overlayButtons[this.overlayFocus]?.setHighlighted(
      this.gamepadConnected,
    )
    this.secondaryHint?.setVisible(this.gamepadConnected)
  }

  /** Keeps the match's own clear handler and adds the presentation on top. */
  private chainClear(player: Player, index: number): void {
    const previous = player.events.onClear
    player.events.onClear = (source, event) => {
      previous?.(source, event)
      this.handleClear(index, event)
    }
    const previousLock = player.events.onLock
    player.events.onLock = (source) => {
      previousLock?.(source)
      playSound('lock', 0.6)
    }
    const previousSpin = player.events.onSpin
    player.events.onSpin = (source, tSpin) => {
      previousSpin?.(source, tSpin)
      const message = tSpin === 'mini' ? t('miniTSpin') : t('tSpin')
      this.slots[index]?.announcer.show(
        message,
        TEXT_COLORS.accentAlt,
        '',
        TEXT_COLORS.onBoard,
        800,
      )
      playSound('tspin', 0.95)
    }
    const previousLevel = player.events.onLevelUp
    player.events.onLevelUp = (source, level) => {
      previousLevel?.(source, level)
      playSound('levelup', 0.9)
      this.slots[index]?.announcer.show(
        t('level') + ' ' + level,
        TEXT_COLORS.highlight,
        '',
        TEXT_COLORS.onBoard,
        700,
      )
    }
  }

  private bindMatchEvents(match: VersusMatch): void {
    match.events.onAttack = (_attacker, defender, rows) => {
      const index = this.slots.findIndex((slot) => slot.player === defender)
      if (index < 0) return
      this.slots[index].announcer.show(
        t('garbageIncoming'),
        TEXT_COLORS.danger,
        tf('rows', { count: String(rows) }),
        TEXT_COLORS.onBoard,
        900,
      )
      playSound('garbage', 1)
    }
    match.events.onRoundWin = (winner) => {
      this.finished = true
      const index = this.slots.findIndex((slot) => slot.player === winner)
      // The round is over but the match is not, so the track only waits.
      pauseBgm()
      this.showOverlay({
        title: tf('playerWins', { player: this.playerName(index) }),
        stats: this.scoreColumns(),
        buttons: [
          {
            label: t('nextRound'),
            color: COLORS.accent,
            onClick: () => this.restart(false),
          },
        ],
      })
    }
    match.events.onMatchWin = (winner) => {
      this.finished = true
      const index = this.slots.findIndex((slot) => slot.player === winner)
      stopBgm()
      this.showOverlay({
        title: tf('matchWinner', { player: this.playerName(index) }),
        stats: this.scoreColumns(),
        buttons: [
          {
            label: t('rematch'),
            color: COLORS.accent,
            onClick: () => this.restart(true),
          },
          {
            label: t('menu'),
            color: COLORS.panelLight,
            onClick: () => this.scene.start(SCENE_MENU),
          },
        ],
      })
    }
  }

  private playerName(index: number): string {
    return index === 1 ? t('player2') : t('player1')
  }

  /** Both sides' scores, one column each. */
  private scoreColumns(): OverlayStat[] {
    const players = this.match?.players ?? []
    return players.map((player, index) => ({
      label: this.playerName(index),
      value: String(player.score),
    }))
  }

  private syncSlot(slot: Slot): void {
    const player = slot.player
    slot.board.setBoard(player.board)
    slot.board.setPiece(
      player.piece,
      player.rotation,
      player.pieceX,
      player.pieceY,
      this.ghostY(player),
    )
    slot.board.render()
    slot.hold.setPiece(player.holdType)
    slot.next.setQueue(player.nextQueue)
    slot.hud.setStats(player.score, player.lines, player.level)
    const pending = player.pendingGarbageTotal
    slot.badge.setText(
      pending > 0 ? tf('garbageCount', { count: String(pending) }) : '',
    )
  }

  private ghostY(player: Player): number {
    if (player.piece === null) return player.pieceY
    const cells = pieceCells(player.piece, player.rotation)
    let y = player.pieceY
    while (player.board.canPlace(cells, player.pieceX, y + 1)) y++
    return y
  }

  private handleClear(index: number, event: ClearEvent): void {
    const slot = this.slots[index]
    if (!slot) return
    slot.board.flashRows(event.rows)

    const heavy =
      event.lines >= 4 || event.tSpin !== 'none' || event.perfectClear
    slot.board.shake(heavy ? 5 : event.lines >= 2 ? 2 : 0)

    const extras: string[] = []
    if (event.b2b) extras.push(t('backToBack'))
    if (event.combo > 1) extras.push(t('combo') + ' ' + event.combo)
    if (event.perfectClear) extras.push(t('perfectClear'))

    let message = t('single')
    let color = TEXT_COLORS.accentAlt
    if (event.tSpin === 'full') {
      message = t('tSpin')
      color = TEXT_COLORS.accentAlt
      playSound('tspin', 1)
    } else if (event.tSpin === 'mini') {
      message = t('miniTSpin')
      color = TEXT_COLORS.accentAlt
      playSound('tspin', 0.95)
    } else if (event.lines >= 4) {
      message = t('tetris')
      color = TEXT_COLORS.highlight
      playSound('tetris', 1)
    } else if (event.lines === 3) {
      message = t('triple')
      playSound('clear', 0.85)
    } else if (event.lines === 2) {
      message = t('double')
      playSound('clear', 0.85)
    } else {
      playSound('clear', 0.8)
    }

    if (event.perfectClear) playSound('tetris', 0.9)
    slot.announcer.show(
      message,
      color,
      extras.join('  ·  '),
      TEXT_COLORS.onBoard,
      1000,
    )
  }

  private handleGameOver(player: Player): void {
    if (this.finished) return
    this.finished = true
    const storage = getStorage(this)
    storage.setBestScore(player.score)
    // The run is over, so the music stops instead of playing under the
    // result screen until the player picks another mode.
    stopBgm()
    this.showOverlay({
      title: t('gameOver'),
      stats: [
        { label: t('score'), value: String(player.score) },
        { label: t('best'), value: String(storage.getBestScore()) },
      ],
      buttons: [
        {
          label: t('retry'),
          color: COLORS.accent,
          onClick: () => this.scene.restart({ mode: 'solo' }),
        },
        {
          label: t('menu'),
          color: COLORS.panelLight,
          onClick: () => this.scene.start(SCENE_MENU),
        },
      ],
    })
  }

  /** Starts a new round, or a whole new match when the score is wiped too. */
  private restart(resetScore: boolean): void {
    this.clearOverlay()
    this.paused = false
    this.finished = false
    startBgm()
    if (resetScore) {
      this.match?.resetMatch()
    } else {
      this.match?.resetRound()
    }
    for (const slot of this.slots) {
      slot.board.setBoard(slot.player.board)
      slot.hold.setPiece(null)
      slot.next.setQueue(slot.player.nextQueue)
      slot.announcer.hide()
      slot.badge.setText('')
      slot.hud.setStats(0, 0, 1)
    }
  }

  private togglePause(): void {
    if (this.finished) return
    this.paused = !this.paused
    for (const slot of this.slots) slot.player.releaseAll()
    if (!this.paused) {
      this.clearOverlay()
      startBgm()
      return
    }
    pauseBgm()
    this.showOverlay({
      title: t('paused'),
      buttons: [
        {
          label: t('resume'),
          color: COLORS.accent,
          onClick: () => this.togglePause(),
        },
        {
          label: t('menu'),
          color: COLORS.panelLight,
          onClick: () => this.scene.start(SCENE_MENU),
        },
      ],
    })
  }

  private showOverlay(state: OverlayState): void {
    this.clearOverlay()
    this.overlayState = state

    // The panel is sized to its content: the title, an optional row of
    // score columns and a vertical column of buttons.
    const stats = state.stats ?? []
    const hasStats = stats.length > 0
    const count = state.buttons.length
    const titleGap = hasStats ? OVERLAY_TITLE_GAP : OVERLAY_COLUMN_GAP
    const columnHeight =
      count * OVERLAY_BUTTON_HEIGHT + (count - 1) * OVERLAY_BUTTON_GAP
    const contentHeight =
      OVERLAY_TITLE_HEIGHT +
      titleGap +
      (hasStats ? OVERLAY_STATS_HEIGHT + OVERLAY_COLUMN_GAP : 0) +
      columnHeight
    const panelHeight = contentHeight + OVERLAY_PADDING * 2
    const panelTop = DESIGN_HEIGHT / 2 - panelHeight / 2
    const titleY = panelTop + OVERLAY_PADDING + OVERLAY_TITLE_HEIGHT / 2
    const statsTop = titleY + OVERLAY_TITLE_HEIGHT / 2 + titleGap
    const columnTop = hasStats
      ? statsTop + OVERLAY_STATS_HEIGHT + OVERLAY_COLUMN_GAP
      : statsTop

    // The shade covers the whole window, not only the design area.
    const area = getVisibleArea()
    const dim = this.add.rectangle(
      area.x + area.width / 2,
      area.y + area.height / 2,
      area.width,
      area.height,
      COLORS.shadow,
      0.78,
    )
    dim.setInteractive()
    this.overlayObjects.push(dim)

    this.overlayObjects.push(
      createPanel(
        this,
        DESIGN_WIDTH / 2 - OVERLAY_WIDTH / 2,
        panelTop,
        OVERLAY_WIDTH,
        panelHeight,
        { border: COLORS.accent },
      ),
    )

    this.overlayObjects.push(
      addSharpText(this, s(DESIGN_WIDTH / 2), s(titleY), state.title, 30, {
        color: TEXT_COLORS.highlight,
        fontStyle: 'bold',
        align: 'center',
        stroke: TEXT_COLORS.outline,
        strokeThickness: s(7),
      }).setOrigin(0.5),
    )

    // Each number gets a column of its own, so the digits stay in line
    // instead of drifting with the width of the label in front of them.
    stats.forEach((stat, index) => {
      const centerX =
        DESIGN_WIDTH / 2 +
        (index - (stats.length - 1) / 2) * OVERLAY_STATS_SPACING
      this.overlayObjects.push(
        addSharpText(this, s(centerX), s(statsTop + 11), stat.label, 12, {
          color: TEXT_COLORS.mutedText,
          fontStyle: 'bold',
        }).setOrigin(0.5),
      )
      this.overlayObjects.push(
        addSharpText(this, s(centerX), s(statsTop + 34), stat.value, 24, {
          color: TEXT_COLORS.text,
          fontStyle: 'bold',
        }).setOrigin(0.5),
      )
    })

    state.buttons.forEach((button, index) => {
      const created = createButton(this, {
        label: button.label,
        x: DESIGN_WIDTH / 2,
        y:
          columnTop +
          OVERLAY_BUTTON_HEIGHT / 2 +
          index * (OVERLAY_BUTTON_HEIGHT + OVERLAY_BUTTON_GAP),
        minWidth: 132,
        height: OVERLAY_BUTTON_HEIGHT,
        fontSize: 16,
        color: button.color,
        onClick: button.onClick,
      })
      this.overlayObjects.push(created.container)
      this.overlayButtons.push(created)
    })
    this.overlayFocus = 0
    this.overlayButtons[this.overlayFocus]?.setHighlighted(
      this.gamepadConnected,
    )
  }

  private clearOverlay(): void {
    for (const object of this.overlayObjects) object.destroy()
    this.overlayObjects = []
    this.overlayButtons = []
    this.overlayFocus = 0
    this.overlayState = null
  }

  /** The render scale changed, so every drawn element has to be rebuilt. */
  private relayout(): void {
    this.buildView()
    if (this.overlayState) this.showOverlay(this.overlayState)
  }

  private cleanup(): void {
    this.events.off(RELAYOUT_EVENT, this.relayout, this)
    stopBgm()
    gamepads.off('connected', this.onGamepadChange, this)
    gamepads.off('disconnected', this.onGamepadChange, this)
    this.clearOverlay()
    this.destroyView()
    this.menuKeyBinding?.destroy()
    this.menuKeyBinding = null
    for (const binding of this.keyBindings) binding.destroy()
    this.keyBindings = []
    for (const binding of this.padBindings) binding.destroy()
    this.padBindings = []
  }
}
