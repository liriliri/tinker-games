import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'
import type { CubeSize } from '../game/model'
import { ConfirmModal } from './confirmModal'
import { HudBottom } from './hudBottom'
import { HudTop, type HudTopState } from './hudTop'

export class GameUI extends Component {
  readonly stageEl: HTMLElement
  private readonly errorEl: HTMLElement
  private readonly hudTop: HudTop
  private readonly hudBottom: HudBottom
  private readonly confirmModal: ConfirmModal

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div id="cube-stage" role="img" aria-label="${t('cubeLabel')}"></div>
      <div id="webgl-error" class="hidden"></div>
      <div id="hud-top" class="hud"></div>
      <div id="hud-bottom" class="hud hud-bottom"></div>
      <div id="confirm-modal" class="modal hidden" aria-hidden="true"></div>
    `)

    const host = (id: string) => this.find(`#${id}`).get(0) as HTMLElement
    this.stageEl = host('cube-stage')
    this.errorEl = host('webgl-error')
    this.errorEl.textContent = t('webglError')

    this.hudTop = new HudTop(host('hud-top'), {
      onSizeChange: (size: CubeSize) => this.emit('size', size),
      onToggleHint: () => this.emit('hint'),
      onScramble: () => this.emit('scramble'),
    })
    this.hudBottom = new HudBottom(host('hud-bottom'))
    this.confirmModal = new ConfirmModal(host('confirm-modal'), {
      onCancel: () => this.emit('confirmCancel'),
      onConfirm: () => this.emit('confirmOk'),
    })
  }

  observeInsets(onChange: (top: number, bottom: number) => void): () => void {
    const sync = () =>
      onChange(this.hudTop.element.offsetHeight, this.hudBottom.element.offsetHeight)
    const ro = new ResizeObserver(sync)
    ro.observe(this.hudTop.element)
    ro.observe(this.hudBottom.element)
    sync()
    return () => ro.disconnect()
  }

  showError(): void {
    this.errorEl.classList.remove('hidden')
  }

  updateTop(state: HudTopState): void {
    this.hudTop.update(state)
  }

  setTimer(value: string, showLive: boolean, bestText: string): void {
    this.hudBottom.setTimer(value, showLive, bestText)
  }

  setMoves(count: number, show: boolean, dim: boolean): void {
    this.hudBottom.setMoves(count, show, dim)
  }

  openConfirm(title: string): void {
    this.confirmModal.open(title)
  }

  closeConfirm(): void {
    this.confirmModal.close()
  }
}
