import { chime, enableAudio } from '../lib/audio'
import { t } from 'tinker-share/lib/i18n'
import { GOAL, type Game } from '../game/game'
import { speciesName, type Species } from '../game/species'

export type Screen = 'intro' | 'playing' | 'paused' | 'end'

const BEST_KEY = 'hungry-fish-endless-best'
const MUTE_KEY = 'fish-muted'

export class Overlay {
  readonly sound = document.querySelector<HTMLButtonElement>('#sound')!
  private readonly menu = document.querySelector<HTMLElement>('main')!
  private readonly hud = document.querySelector<HTMLElement>('header')!
  private readonly title = this.menu.querySelector('h1')!
  private readonly heading = this.menu.querySelector('h2')!
  private readonly detail = this.menu.querySelector('p')!
  private readonly footnote = this.menu.querySelector('footer')!
  private readonly play = this.menu.querySelector<HTMLButtonElement>('#play')!
  private readonly pause = this.hud.querySelector<HTMLButtonElement>('#pause')!
  private readonly hearts = this.hud.querySelector('strong')!
  private readonly lengthLabel = this.hud.querySelector('b')!
  private readonly progress = this.hud.querySelector('progress')!
  private readonly score = this.hud.querySelector('span')!
  private readonly combo = document.querySelector<HTMLElement>('aside')!
  private best = Number(localStorage.getItem(BEST_KEY))
  private soundOff = localStorage.getItem(MUTE_KEY) === '1'

  constructor(
    private readonly game: Game,
    private readonly canvas: HTMLCanvasElement,
    onToggle: () => void,
  ) {
    game.onEvolve = (kind) => this.evolve(kind)
    game.onBite = (points, gain) => this.bite(points, gain)
    this.play.addEventListener('click', onToggle)
    this.pause.addEventListener('click', onToggle)
    this.sound.addEventListener('click', () => this.toggleSound())
    this.pause.setAttribute('aria-label', t('pause'))
    document.title = t('title')
    this.syncSound()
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
    document.body.append(popup)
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
