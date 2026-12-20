import Component from 'licia/Component'
import lpad from 'licia/lpad'

interface PlayerStats {
  lives: number
  score: number
}

export class BattleHud extends Component {
  private readonly elements: ReturnType<BattleHud['findElements']>

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div class="hud-top">
        <div class="chip">
          <span class="chip-label" data-i18n="stage">STAGE</span>
          <span class="chip-value" id="stage-number">1</span>
        </div>
        <div class="chip chip--enemies">
          <span class="chip-label" data-i18n="enemies">ENEMY</span>
          <span class="chip-value" id="enemy-count">20</span>
        </div>
      </div>

      <div class="hud-bottom">
        <div class="player-card" id="player-card-1">
          <div class="player-name" data-i18n="p1">P1</div>
          <div class="player-stats">
            <span class="stat">
              <i data-i18n="lives">LIVES</i>
              <b id="p1-lives">3</b>
            </span>
            <span class="stat">
              <i data-i18n="score">SCORE</i>
              <b id="p1-score">0</b>
            </span>
          </div>
        </div>
        <div class="player-card" id="player-card-2" hidden>
          <div class="player-name" data-i18n="p2">P2</div>
          <div class="player-stats">
            <span class="stat">
              <i data-i18n="lives">LIVES</i>
              <b id="p2-lives">3</b>
            </span>
            <span class="stat">
              <i data-i18n="score">SCORE</i>
              <b id="p2-score">0</b>
            </span>
          </div>
        </div>
      </div>
    `)
    this.elements = this.findElements()
    this.setup({
      option: {
        stage: (value: string) => {
          this.elements.stageNumber.textContent = value
        },
        enemies: (value: number) => {
          this.elements.enemyCount.textContent = String(value)
        },
      },
    })
  }

  private findElements() {
    const get = (id: string) => this.find(`#${id}`).get(0) as HTMLElement
    return {
      stageNumber: get('stage-number'),
      enemyCount: get('enemy-count'),
      playerCards: [get('player-card-1'), get('player-card-2')],
      playerLives: [get('p1-lives'), get('p2-lives')],
      playerScores: [get('p1-score'), get('p2-score')],
    }
  }

  setPlayerCount(count: number) {
    this.elements.playerCards[1].hidden = count < 2
  }

  show() {
    this.container.hidden = false
  }

  hide() {
    this.container.hidden = true
  }

  setStage(stage: number | string) {
    this.setOption(
      'stage',
      typeof stage === 'number' ? lpad(String(stage), 2, '0') : stage,
    )
  }

  setEnemyCount(remaining: number) {
    this.setOption('enemies', remaining)
  }

  setPlayerStats(index: 0 | 1, stats: PlayerStats) {
    this.elements.playerLives[index].textContent = String(stats.lives)
    this.elements.playerScores[index].textContent = String(stats.score)
  }
}
