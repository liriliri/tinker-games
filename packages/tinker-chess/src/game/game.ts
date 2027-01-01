import type { WebGPURenderer } from 'three/webgpu'
import clamp from 'licia/clamp'
import contain from 'licia/contain'
import filter from 'licia/filter'
import last from 'licia/last'
import map from 'licia/map'
import min from 'licia/min'
import { AudioKit } from '../lib/audio'
import { bindInput } from '../lib/input'
import {
  cellToWorld,
  createScene,
  updateSceneMotion,
  type ChessScene,
} from './scene'
import {
  loadDifficulty,
  loadMode,
  saveDifficulty,
  saveMode,
} from '../lib/storage'
import type { GameUI } from '../ui/gameUI'
import { chooseMove, type Difficulty } from './ai'
import {
  CELL_COUNT,
  COLUMNS,
  generateLegalMoves,
  index,
  makeMove,
  newPosition,
  positionKey,
  resultFor,
  ROWS,
  type Move,
} from './rules'
import {
  computerSide,
  createGameState,
  savePosition,
  type GameState,
  type Mode,
} from './state'

/** A finished match: the side that won, or a draw. */
export type MatchResult = 'white' | 'black' | 'draw'

/**
 * The match itself: the board state, the computer opponent, and everything
 * the UI shows. The UI reports what the player does; the game reacts.
 */
export class Game {
  private readonly scene: ChessScene
  private readonly ui: GameUI
  private readonly audio: AudioKit
  private readonly state: GameState
  private selectedMoves: Move[] = []
  private matchVersion = 0
  private lastMove: Move | null = null
  private renderScheduled = false
  private computerMoveTimer: number | undefined
  private resultTimer: number | undefined

  constructor(renderer: WebGPURenderer, ui: GameUI) {
    this.ui = ui
    this.audio = new AudioKit()
    this.state = createGameState(loadMode(), loadDifficulty())
    this.scene = createScene(renderer, () => this.requestRender())

    this.scene.onPieceMotionComplete(() => this.audio.play())
    this.ui.on('start', () => this.startMatch())
    this.ui.on('menu', () => this.openMenu())
    this.ui.on('undo', () => this.undo())
    this.ui.on('sound', () => this.toggleSound())
    this.ui.on('mode', (mode: Mode) => this.setMode(mode))
    this.ui.on('difficulty', (difficulty: Difficulty) =>
      this.setDifficulty(difficulty),
    )

    bindInput(this.scene, {
      getPhase: () =>
        this.scene.isPieceMoving() ? 'thinking' : this.state.phase,
      getCursor: () => this.state.cursor,
      setCursor: (cell) => this.setCursor(cell),
      moveCursor: (rowDelta, columnDelta) =>
        this.moveCursor(rowDelta, columnDelta),
      selectCell: (cell) => this.selectCell(cell),
      startMatch: () => this.startMatch(),
      openMenu: () => this.openMenu(),
      undo: () => this.undo(),
      unlockAudio: () => this.audio.unlock(),
      requestRender: () => this.requestRender(),
    })

    window.addEventListener('resize', () => {
      this.scene.resize()
      this.requestRender()
    })

    this.ui.setMode(this.state.mode)
    this.ui.setDifficulty(this.state.difficulty)
    this.ui.showMenu()
  }

  start() {
    this.refresh()
  }

  // ------------------------------------------------------------------ match

  private startMatch() {
    this.resetMatchState('play')
    this.ui.hideMenu()
    this.audio.unlock()
    this.refresh()
  }

  private openMenu() {
    this.resetMatchState('menu')
    this.ui.showMenu()
    this.refresh()
  }

  private resetMatchState(phase: 'menu' | 'play') {
    this.cancelTimers()
    this.matchVersion++
    this.state.position = newPosition()
    this.state.history.length = 0
    this.state.moves.length = 0
    this.state.phase = phase
    this.state.cursor = 52
    this.state.selected = null
    this.state.legalTargets = []
    this.selectedMoves = []
    this.lastMove = null
  }

  private setMode(mode: Mode) {
    this.state.mode = mode
    saveMode(mode)
    this.ui.setMode(mode)
    this.refresh()
  }

  private setDifficulty(difficulty: Difficulty) {
    this.state.difficulty = difficulty
    saveDifficulty(difficulty)
    this.ui.setDifficulty(difficulty)
  }

  private toggleSound() {
    this.state.sound = !this.state.sound
    this.audio.setEnabled(this.state.sound)
    this.ui.setSoundEnabled(this.state.sound)
  }

  private undo() {
    if (
      this.state.phase === 'menu' ||
      this.state.phase === 'thinking' ||
      this.scene.isPieceMoving() ||
      this.state.history.length === 0
    ) {
      return
    }
    this.cancelTimers()
    const count = this.state.mode === 'pve' ? min(2, this.state.history.length) : 1
    for (let step = 0; step < count; step++) {
      this.state.position = this.state.history.pop()!
      this.state.moves.pop()
    }
    this.matchVersion++
    this.state.phase = 'play'
    this.state.selected = null
    this.state.legalTargets = []
    this.selectedMoves = []
    this.lastMove = last(this.state.moves) ?? null
    this.state.cursor = this.lastMove?.to ?? 52
    this.refresh()
  }

  // ------------------------------------------------------------------- moves

  private commitMove(move: Move) {
    savePosition(this.state)
    this.state.moves.push(move)
    this.state.position = makeMove(this.state.position, move)
    this.state.selected = null
    this.state.legalTargets = []
    this.selectedMoves = []
    this.lastMove = move
    this.audio.unlock()
    this.refresh()

    const result = resultFor(this.state.position, this.repetitionCount())
    if (result !== 'playing') {
      this.state.phase = 'over'
      this.refresh()
      this.scheduleResult(result)
      return
    }
    if (
      this.state.mode === 'pve' &&
      this.state.position.turn === computerSide
    ) {
      this.scheduleComputerMove()
    }
  }

  private selectCell(cell: number) {
    if (this.state.phase !== 'play' || this.scene.isPieceMoving()) return
    this.setCursor(cell)
    if (
      this.state.selected !== null &&
      contain(this.state.legalTargets, cell)
    ) {
      const candidates = filter(
        this.selectedMoves,
        (move) => move.from === this.state.selected && move.to === cell,
      )
      if (candidates.length > 1) {
        this.ui.showPromotion(
          candidates,
          this.state.position.turn,
          (move) => this.commitMove(move),
        )
      } else if (candidates[0]) {
        this.commitMove(candidates[0])
      }
      return
    }
    const piece = this.state.position.board[cell]
    if (piece !== 0 && Math.sign(piece) === this.state.position.turn) {
      this.state.selected = cell
      this.selectedMoves = filter(
        generateLegalMoves(this.state.position),
        (move) => move.from === cell,
      )
      this.state.legalTargets = map(this.selectedMoves, (move) => move.to)
    } else {
      this.state.selected = null
      this.state.legalTargets = []
      this.selectedMoves = []
    }
    this.refresh()
  }

  private moveCursor(rowDelta: number, columnDelta: number) {
    const row = Math.floor(this.state.cursor / COLUMNS)
    const column = this.state.cursor % COLUMNS
    const nextRow = clamp(row + rowDelta, 0, ROWS - 1)
    const nextColumn = clamp(column + columnDelta, 0, COLUMNS - 1)
    this.setCursor(index(nextRow, nextColumn))
  }

  private setCursor(cell: number) {
    this.state.cursor = clamp(cell, 0, CELL_COUNT - 1)
    this.refresh()
  }

  private repetitionCount() {
    const key = positionKey(this.state.position)
    return filter(
      [...this.state.history, this.state.position],
      (position) => positionKey(position) === key,
    ).length
  }

  // ---------------------------------------------------------------- computer

  private scheduleComputerMove() {
    this.state.phase = 'thinking'
    const currentMatch = this.matchVersion
    this.refresh()
    const runWhenReady = () => {
      this.computerMoveTimer = undefined
      if (currentMatch !== this.matchVersion) return
      if (this.scene.isPieceMoving()) {
        this.computerMoveTimer = window.setTimeout(runWhenReady, 40)
        return
      }
      this.runComputerMove()
    }
    this.computerMoveTimer = window.setTimeout(runWhenReady, 220)
  }

  private runComputerMove() {
    if (this.state.phase !== 'thinking' || this.scene.isPieceMoving()) return
    const move = chooseMove(this.state.position, this.state.difficulty)
    if (!move) {
      this.finish(
        resultFor(
          this.state.position,
          this.repetitionCount(),
        ) as MatchResult,
      )
      return
    }
    this.state.phase = 'play'
    this.setCursor(move.to)
    this.commitMove(move)
  }

  private scheduleResult(result: MatchResult) {
    const currentMatch = this.matchVersion
    const showWhenReady = () => {
      this.resultTimer = undefined
      if (currentMatch !== this.matchVersion) return
      if (this.scene.isPieceMoving()) {
        this.resultTimer = window.setTimeout(showWhenReady, 40)
        return
      }
      this.resultTimer = window.setTimeout(() => {
        this.resultTimer = undefined
        if (currentMatch === this.matchVersion) this.finish(result)
      }, 2000)
    }
    showWhenReady()
  }

  private finish(result: MatchResult) {
    this.state.phase = 'over'
    this.state.selected = null
    this.state.legalTargets = []
    this.selectedMoves = []
    this.ui.showResult(result)
    this.refresh()
  }

  private cancelTimers() {
    if (this.computerMoveTimer !== undefined) {
      window.clearTimeout(this.computerMoveTimer)
      this.computerMoveTimer = undefined
    }
    if (this.resultTimer !== undefined) {
      window.clearTimeout(this.resultTimer)
      this.resultTimer = undefined
    }
  }

  // ----------------------------------------------------------------- render

  private refresh() {
    const selectedCell = this.state.selected
    const lastMoveCell = this.lastMove?.to ?? null
    this.scene.syncBoard(this.state.position.board, this.lastMove)
    this.scene.updateSelection(this.state.selected, this.state.legalTargets)
    this.scene.updateLastMove(
      lastMoveCell !== selectedCell && lastMoveCell !== this.state.cursor
        ? lastMoveCell
        : null,
    )
    this.scene.cursor.visible =
      (this.state.phase === 'play' || this.state.phase === 'thinking') &&
      this.state.cursor !== selectedCell
    const point = cellToWorld(
      Math.floor(this.state.cursor / COLUMNS),
      this.state.cursor % COLUMNS,
    )
    this.scene.cursor.position.x = point.x
    this.scene.cursor.position.z = point.z
    this.ui.setTurn(this.state)
    this.ui.setUndoEnabled(
      this.state.history.length > 0 && this.state.phase !== 'thinking',
    )
    this.requestRender()
  }

  private requestRender() {
    if (this.renderScheduled) return
    this.renderScheduled = true
    requestAnimationFrame(this.renderFrame)
  }

  private renderFrame = (now: number) => {
    this.renderScheduled = false
    const hasSceneMotion = updateSceneMotion(this.scene, now)
    const hasPieceMotion = this.scene.updatePieceMotion(now)
    const hasMotion = hasSceneMotion || hasPieceMotion
    this.scene.renderer.render(this.scene.scene, this.scene.camera)
    if (hasMotion) this.requestRender()
  }
}
