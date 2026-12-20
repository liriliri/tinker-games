import Component from 'licia/Component'
import { isInCheck, WHITE } from '../game/rules'
import type { GameState } from '../game/state'
import { t } from 'tinker-share/lib/i18n'

/** The status column above the board: whose turn it is. */
export class GameInfo extends Component {
  private readonly pill: HTMLElement
  private readonly stone: HTMLElement
  private readonly label: HTMLElement

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div class="turn-pill">
        <span class="turn-stone white"></span>
        <span class="turn-label"></span>
      </div>
      <p class="hint">${t('hint')}</p>
      <p class="rules-note">${t('rulesNote')}</p>
    `)
    this.pill = this.find('.turn-pill').get(0) as HTMLElement
    this.stone = this.find('.turn-stone').get(0) as HTMLElement
    this.label = this.find('.turn-label').get(0) as HTMLElement
  }

  /** Show who is to move, whether the king is in check, or that the computer thinks. */
  setTurn(state: GameState) {
    const { position } = state
    const thinking = state.phase === 'thinking'
    const inCheck =
      (state.phase === 'play' || thinking) && isInCheck(position, position.turn)
    let label = position.turn === WHITE ? t('whiteTurn') : t('blackTurn')
    if (state.mode === 'pve') {
      label = thinking
        ? t('cpuThinking')
        : position.turn === WHITE
          ? t('yourMove')
          : t('cpuThinking')
    }
    if (inCheck && !thinking) label = t('check')
    this.label.textContent = label
    this.stone.className = `turn-stone ${
      position.turn === WHITE ? 'white' : 'black'
    }`
    this.pill.classList.toggle('thinking', thinking)
    this.pill.classList.toggle('check', inCheck)
  }
}
