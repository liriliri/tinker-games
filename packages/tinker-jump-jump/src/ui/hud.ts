import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'

/** The panels at the top: this run's score and the best score. */
export class Hud extends Component {
  private readonly score: HTMLElement
  private readonly best: HTMLElement

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div id="score-panel" class="hud-panel">
        <span class="hud-label">${t('score')}</span>
        <span id="score">0</span>
      </div>
      <div id="best-panel" class="hud-panel">
        <span class="hud-label">${t('best')}</span>
        <span id="best">0</span>
      </div>
    `)
    this.score = this.find('#score').get(0) as HTMLElement
    this.best = this.find('#best').get(0) as HTMLElement
  }

  setScore(value: number) {
    this.score.textContent = String(value)
  }

  setBest(value: number) {
    this.best.textContent = String(value)
  }
}
