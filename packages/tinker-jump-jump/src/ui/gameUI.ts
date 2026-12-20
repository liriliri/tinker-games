import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'
import { GameOver } from './gameOver'
import { Hud } from './hud'

/**
 * The DOM side of the game: the score panels, the hint, the game-over card
 * and the floating score. What the player does leaves as an event.
 */
export class GameUI extends Component {
  private readonly hud: Hud
  private readonly gameOver: GameOver
  private readonly hint: HTMLElement
  private readonly floatScore: HTMLElement

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div id="hud"></div>
      <div id="hint" class="hint">${t('hint')}</div>
      <div id="overlay" class="overlay hidden" aria-hidden="true"></div>
      <div id="float-score" class="float-score" aria-hidden="true"></div>
    `)
    const host = (id: string) => this.find(`#${id}`).get(0) as HTMLElement
    this.hud = new Hud(host('hud'))
    this.hint = host('hint')
    this.gameOver = new GameOver(host('overlay'), {
      onRestart: () => this.emit('restart'),
    })
    this.floatScore = host('float-score')
  }

  setScore(value: number) {
    this.hud.setScore(value)
  }

  setBest(value: number) {
    this.hud.setBest(value)
  }

  showHint() {
    this.hint.classList.remove('hidden')
  }

  hideHint() {
    this.hint.classList.add('hidden')
  }

  showGameOver(score: number, isNewBest: boolean) {
    this.gameOver.show(score, isNewBest)
  }

  hideGameOver() {
    this.gameOver.hide()
  }

  /** The score that pops up over the board on every landing. */
  showFloatScore(value: number, perfect: boolean) {
    this.floatScore.textContent = `+${value}`
    this.floatScore.classList.toggle('is-perfect', perfect)
    this.floatScore.classList.remove('is-show')
    void this.floatScore.offsetWidth
    this.floatScore.classList.add('is-show')
  }
}
