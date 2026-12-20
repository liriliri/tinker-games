import Component from 'licia/Component'
import type { Difficulty } from '../game/ai'
import type { GameState, Mode } from '../game/state'
import type { Move, Side } from '../game/rules'
import { GameInfo } from './gameInfo'
import { MenuPanel } from './menuPanel'
import { PromotionPanel } from './promotionPanel'
import { ResultPanel } from './resultPanel'
import { TopBar } from './topBar'

/**
 * The DOM side of the game: the top bar, the status column and the panels
 * that sit over the board. What the player does leaves as an event.
 */
export class GameUI extends Component {
  private readonly topBar: TopBar
  private readonly gameInfo: GameInfo
  private readonly menuPanel: MenuPanel
  private readonly promotionPanel: PromotionPanel
  private readonly resultPanel: ResultPanel

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <header id="topbar" class="topbar"></header>
      <aside id="game-info" class="game-info"></aside>
      <section id="panel-menu" class="overlay hidden"></section>
      <section id="panel-promotion" class="overlay hidden"></section>
      <section id="panel-result" class="overlay hidden"></section>
    `)
    const host = (id: string) => this.find(`#${id}`).get(0) as HTMLElement
    this.topBar = new TopBar(host('topbar'), {
      onMenu: () => this.emit('menu'),
      onUndo: () => this.emit('undo'),
      onToggleSound: () => this.emit('sound'),
    })
    this.gameInfo = new GameInfo(host('game-info'))
    this.menuPanel = new MenuPanel(host('panel-menu'), {
      onStart: () => this.emit('start'),
      onMode: (mode: Mode) => this.emit('mode', mode),
      onDifficulty: (difficulty: Difficulty) =>
        this.emit('difficulty', difficulty),
    })
    this.promotionPanel = new PromotionPanel(host('panel-promotion'))
    this.resultPanel = new ResultPanel(host('panel-result'), {
      onAgain: () => this.emit('start'),
      onMenu: () => this.emit('menu'),
    })
  }

  showMenu() {
    this.resultPanel.hide()
    this.promotionPanel.hide()
    this.menuPanel.show()
  }

  hideMenu() {
    this.menuPanel.hide()
  }

  showPromotion(
    moves: Move[],
    side: Side,
    onChoose: (move: Move) => void,
  ) {
    this.promotionPanel.show(moves, side, onChoose)
  }

  showResult(result: 'white' | 'black' | 'draw') {
    this.menuPanel.hide()
    this.resultPanel.showResult(result)
  }

  setTurn(state: GameState) {
    this.gameInfo.setTurn(state)
  }

  setUndoEnabled(enabled: boolean) {
    this.topBar.setUndoEnabled(enabled)
  }

  setSoundEnabled(enabled: boolean) {
    this.topBar.setSoundEnabled(enabled)
  }

  setMode(mode: Mode) {
    this.menuPanel.setMode(mode)
  }

  setDifficulty(difficulty: Difficulty) {
    this.menuPanel.setDifficulty(difficulty)
  }
}
