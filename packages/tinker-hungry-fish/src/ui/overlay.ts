import Component from 'licia/Component'
import { chime, enableAudio } from '../lib/audio'
import { t } from 'tinker-share/lib/i18n'
import { GOAL, type Game } from '../game/game'
import { speciesName, type Species } from '../game/species'

export type Screen = 'intro' | 'playing' | 'paused' | 'end'

const BEST_KEY = 'hungry-fish-endless-best'
const MUTE_KEY = 'fish-muted'

export class Overlay extends Component {
  readonly canvas: HTMLCanvasElement
  readonly sound: HTMLButtonElement
  private readonly menu: HTMLElement
  private readonly hud: HTMLElement
  private readonly title: HTMLElement
  private readonly heading: HTMLElement
  private readonly detail: HTMLElement
  private readonly footnote: HTMLElement
  private readonly play: HTMLButtonElement
  private readonly pause: HTMLButtonElement
  private readonly hearts: HTMLElement
  private readonly lengthLabel: HTMLElement
  private readonly progress: HTMLProgressElement
  private readonly score: HTMLElement
  private readonly combo: HTMLElement
  private game!: Game
  private best = Number(localStorage.getItem(BEST_KEY))
  private soundOff = localStorage.getItem(MUTE_KEY) === '1'

  constructor(container: HTMLElement, onToggle: () => void) {
    super(container)
    this.setHtml(`
      <div class="lagoon" aria-hidden="true">
        <div class="ocean"></div>
        <div class="shelf"></div>
        <div class="coral-left"></div>
        <div class="coral-right"></div>
      </div>
      <canvas></canvas>
      <button id="sound"></button>
      <header hidden>
        <strong></strong>
        <div id="growth"><b></b><progress max="100"></progress></div>
        <span></span><button id="pause">Ⅱ</button>
      </header>
      <aside hidden></aside>
      <main>
        <h1></h1>
        <section>
          <h2></h2>
          <p></p>
          <button id="play"></button>
          <footer></footer>
        </section>
      </main>
    `)

    this.canvas = this.find('canvas').get(0) as HTMLCanvasElement
    this.sound = this.find('#sound').get(0) as HTMLButtonElement
    this.menu = this.find('main').get(0) as HTMLElement
    this.hud = this.find('header').get(0) as HTMLElement
    this.title = this.find('h1').get(0) as HTMLElement
    this.heading = this.find('h2').get(0) as HTMLElement
    this.detail = this.find('p').get(0) as HTMLElement
    this.footnote = this.find('footer').get(0) as HTMLElement
    this.play = this.find('#play').get(0) as HTMLButtonElement
    this.pause = this.find('#pause').get(0) as HTMLButtonElement
    this.hearts = this.find('header strong').get(0) as HTMLElement
    this.lengthLabel = this.find('#growth b').get(0) as HTMLElement
    this.progress = this.find('progress').get(0) as HTMLProgressElement
    this.score = this.find('header span').get(0) as HTMLElement
    this.combo = this.find('aside').get(0) as HTMLElement

    this.listen('click', '#play', onToggle)
    this.listen('click', '#pause', onToggle)
    this.listen('click', '#sound', () => this.toggleSound())
    this.pause.setAttribute('aria-label', t('pause'))
    document.title = t('title')
    this.syncSound()
  }

  bind(game: Game): void {
    this.game = game
    game.onEvolve = (kind) => this.evolve(kind)
    game.onBite = (points, gain) => this.bite(points, gain)
  }

  get muted(): boolean {
    return this.soundOff
  }

  render(screen: Screen): void {
    const intro = screen === 'intro'
    this.combo.hidden = true
    this.hud.hidden = screen !== 'playing'
    this.menu.hidden = !this.hud.hidden
    this.menu.classList.toggle('intro', intro)
    this.title.textContent = intro ? t('title') : ''
    this.heading.textContent = intro
      ? t('hint')
      : screen === 'paused'
        ? t('paused')
        : this.game.lives
          ? t('won')
          : t('lost')
    this.detail.textContent = intro
      ? t('controls')
      : [
          speciesName(this.game.species) + ' ' + this.game.length + ' cm',
          t('eaten') + ' ' + this.game.eaten,
          t('score') + ' ' + this.game.score,
        ].join(' · ')
    this.footnote.textContent =
      (intro ? t('goal') + '  ·  ' : '') + t('best') + ' ' + this.best
    this.play.textContent = intro
      ? t('start')
      : screen === 'paused'
        ? t('resume')
        : t('retry')
  }

  update(): void {
    const hp = '♥'.repeat(this.game.lives)
    if (this.hearts.textContent !== hp) this.hearts.textContent = hp
    if (
      this.progress.value !== this.game.length ||
      this.score.textContent !== String(this.game.score)
    ) {
      this.lengthLabel.textContent =
        speciesName(this.game.species) +
        ' · ' +
        this.game.length +
        '/' +
        GOAL +
        ' cm'
      this.progress.value = this.game.length
      this.score.textContent = String(this.game.score)
      this.combo.textContent = '×' + this.game.combo
    }
    this.combo.hidden = this.game.combo < 2
    if (this.game.score > this.best) {
      this.best = this.game.score
      localStorage.setItem(BEST_KEY, String(this.best))
    }
  }

  private evolve(kind: Species): void {
    const toast = document.createElement('output')
    toast.textContent = t('evolved') + speciesName(kind) + '!'
    toast.style.cssText = 'left:50%;top:22%;font-size:clamp(20px,4vh,34px)'
    this.hud.append(toast)
    toast.animate(
      [
        { transform: 'translate(-50%,0) scale(.7)', opacity: 0 },
        { transform: 'translate(-50%,0)', opacity: 1, offset: 0.16 },
        { transform: 'translate(-50%,0)', opacity: 1, offset: 0.73 },
        { transform: 'translate(-50%,-20px)', opacity: 0 },
      ],
      1650,
    ).onfinish = () => toast.remove()
    if (!this.soundOff) chime([523, 659, 784, 1046])
  }

  private bite(points: number, gain: number): void {
    const pos = this.game.hero.root.position
    const popup = document.createElement('output')
    popup.style.left =
      Math.max(16, Math.min(84, 50 + (50 * pos.x) / this.game.width)) + '%'
    popup.style.top = 46 - pos.y * 10 + '%'
    popup.textContent = points ? '+' + points + '  ·  +' + gain + ' cm' : '−1 ♥'
    if (!points) {
      popup.style.color = '#ff6170'
      this.canvas.animate(
        [{ boxShadow: 'inset 0 0 90px #fd204f' }, { boxShadow: 'none' }],
        450,
      )
    }
    this.container.append(popup)
    popup.animate(
      [
        { transform: 'translate(-50%,0)' },
        { transform: 'translate(-50%,-65px)', opacity: 0 },
      ],
      850,
    ).onfinish = () => popup.remove()
    if (!this.soundOff)
      chime(
        points
          ? [430 + this.game.combo * 65, 650 + this.game.combo * 65]
          : [200, 130, 85],
      )
  }

  private syncSound(): void {
    this.sound.textContent = this.soundOff ? '🔇' : '🔊'
    this.sound.title = t('sound')
    this.sound.setAttribute('aria-pressed', String(!this.soundOff))
  }

  private toggleSound(): void {
    this.soundOff = !this.soundOff
    localStorage.setItem(MUTE_KEY, this.soundOff ? '1' : '0')
    this.syncSound()
    if (!this.soundOff) {
      enableAudio()
      chime([520, 700])
    }
    this.sound.blur()
  }
}
