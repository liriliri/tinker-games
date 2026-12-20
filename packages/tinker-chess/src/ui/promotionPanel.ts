import Component from 'licia/Component'
import { PIECE_GLYPHS, WHITE, type Move, type Side } from '../game/rules'
import { t } from 'tinker-share/lib/i18n'

/** The chooser shown when a pawn reaches the far rank. */
export class PromotionPanel extends Component {
  private readonly choices: HTMLElement

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div class="promotion-panel">
        <p>${t('promote')}</p>
        <div class="promotion-choices"></div>
      </div>
    `)
    this.choices = this.find('.promotion-choices').get(0) as HTMLElement
  }

  /** Offer one button per candidate move; the panel closes on a choice. */
  show(moves: Move[], side: Side, onChoose: (move: Move) => void) {
    this.choices.replaceChildren()
    for (const move of moves) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'promotion-choice'
      button.textContent =
        PIECE_GLYPHS[move.promotion!][side === WHITE ? 'white' : 'black']
      button.setAttribute('aria-label', `${t('promote')} ${move.promotion}`)
      button.addEventListener('click', () => {
        this.hide()
        onChoose(move)
      })
      this.choices.append(button)
    }
    this.container.classList.remove('hidden')
  }

  hide() {
    this.container.classList.add('hidden')
  }
}
