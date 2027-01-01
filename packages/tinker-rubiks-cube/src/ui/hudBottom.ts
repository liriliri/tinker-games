import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'

export class HudBottom extends Component {
  private readonly timerEl: HTMLElement
  private readonly bestEl: HTMLElement
  private readonly movesBlockEl: HTMLElement
  private readonly movesEl: HTMLElement

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div class="hud-bottom-row">
        <div id="timer-block" class="stat-block">
          <div id="timer" class="stat-value">0.00</div>
          <div id="best" class="stat-label"></div>
        </div>
        <div id="moves-block" class="stat-block moves-block hidden">
          <div id="moves" class="stat-value">0</div>
          <div id="moves-label" class="stat-label">${t('movesLabel')}</div>
        </div>
      </div>
    `)

    this.timerEl = this.find('#timer').get(0) as HTMLElement
    this.bestEl = this.find('#best').get(0) as HTMLElement
    this.movesBlockEl = this.find('#moves-block').get(0) as HTMLElement
    this.movesEl = this.find('#moves').get(0) as HTMLElement
  }

  get element(): HTMLElement {
    return this.container
  }

  setTimer(value: string, showLive: boolean, bestText: string): void {
    this.timerEl.textContent = value
    this.timerEl.classList.toggle('dim', !showLive)
    this.bestEl.textContent = bestText
  }

  setMoves(count: number, show: boolean, dim: boolean): void {
    this.movesBlockEl.classList.toggle('hidden', !show)
    this.movesEl.textContent = String(count)
    this.movesEl.classList.toggle('dim', dim)
  }
}
