import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'

export type GameOverActions = {
  onRestart: () => void
}

/** The card shown when the bottle falls: score, record and a way back. */
export class GameOver extends Component {
  private readonly finalScore: HTMLElement
  private readonly record: HTMLElement

  constructor(container: HTMLElement, actions: GameOverActions) {
    super(container)
    this.setHtml(`
      <div class="overlay-card">
        <p class="overlay-kicker">${t('gameOver')}</p>
        <div class="overlay-score">
          <span class="overlay-score-label">${t('score')}</span>
          <span class="overlay-score-value" id="final-score">0</span>
        </div>
        <p class="overlay-record hidden">${t('newBest')}</p>
        <button id="restart-btn" type="button">${t('playAgain')}</button>
      </div>
    `)
    this.finalScore = this.find('#final-score').get(0) as HTMLElement
    this.record = this.find('.overlay-record').get(0) as HTMLElement
    this.setup({
      events: {
        'click #restart-btn': actions.onRestart,
      },
    })
  }

  show(score: number, isNewBest: boolean) {
    this.finalScore.textContent = String(score)
    this.record.classList.toggle('hidden', !isNewBest)
    this.container.classList.remove('hidden')
    this.container.setAttribute('aria-hidden', 'false')
  }

  hide() {
    this.container.classList.add('hidden')
    this.container.setAttribute('aria-hidden', 'true')
  }
}
