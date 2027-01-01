import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'
import { CUBE_SIZES, type CubeSize } from '../game/model'

export type HudTopOptions = {
  onSizeChange: (size: CubeSize) => void
  onToggleHint: () => void
  onScramble: () => void
}

export type HudTopState = {
  order: CubeSize
  busy: boolean
  failed: boolean
  solved: boolean
  autoSolving: boolean
}

export class HudTop extends Component {
  private readonly sizeButtons: HTMLButtonElement[]
  private readonly hintBtn: HTMLButtonElement
  private readonly scrambleBtn: HTMLButtonElement

  constructor(container: HTMLElement, options: HudTopOptions) {
    super(container)
    const sizeButtonsHtml = CUBE_SIZES.map(
      (size) =>
        `<button type="button" class="toggle" data-size="${size}" aria-label="${size}×${size}">${t('sizeLabel', { n: size })}</button>`,
    ).join('')

    this.setHtml(`
      <div class="hud-row">
        <div id="size-toggles" class="toggle-group">${sizeButtonsHtml}</div>
        <div class="hud-right">
          <button
            type="button"
            id="btn-hint"
            class="btn btn-icon btn-hint"
            aria-pressed="false"
            aria-label="${t('hint')}"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                class="bulb-body"
                d="M9 18h6M10 21h4M12 2a7 7 0 0 0-4 12.6V16a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-1.4A7 7 0 0 0 12 2Z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                class="bulb-rays"
                d="M12 2v-1M5.6 5.6l-.8-.8M18.4 5.6l.8-.8M3.5 12H2.5M21.5 12h-1"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              />
            </svg>
          </button>
          <button type="button" id="btn-scramble" class="btn btn-primary">${t('scramble')}</button>
        </div>
      </div>
    `)

    this.sizeButtons = Array.from(
      this.container.querySelectorAll<HTMLButtonElement>('.toggle'),
    )
    this.hintBtn = this.find('#btn-hint').get(0) as HTMLButtonElement
    this.scrambleBtn = this.find('#btn-scramble').get(0) as HTMLButtonElement

    this.listen('click', '.toggle', (e) => {
      const btn = e.curTarget as HTMLButtonElement
      options.onSizeChange(Number(btn.dataset.size) as CubeSize)
    })
    this.listen('click', '#btn-hint', () => options.onToggleHint())
    this.listen('click', '#btn-scramble', () => options.onScramble())
  }

  get element(): HTMLElement {
    return this.container
  }

  update(state: HudTopState): void {
    const { order, busy, failed, solved, autoSolving } = state
    for (const btn of this.sizeButtons) {
      const size = Number(btn.dataset.size) as CubeSize
      btn.classList.toggle('active', size === order)
      btn.disabled = busy || failed
    }

    this.hintBtn.disabled = failed || solved || busy
    this.hintBtn.classList.toggle('is-on', autoSolving)
    this.hintBtn.setAttribute('aria-pressed', autoSolving ? 'true' : 'false')
    this.hintBtn.setAttribute(
      'aria-label',
      autoSolving ? t('hintStop') : t('hint'),
    )
    this.scrambleBtn.disabled = busy || failed || autoSolving
  }
}
