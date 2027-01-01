import Component from 'licia/Component'
import { t } from 'tinker-share/lib/i18n'

export type ConfirmModalOptions = {
  onCancel: () => void
  onConfirm: () => void
}

export class ConfirmModal extends Component {
  private readonly titleEl: HTMLElement
  private readonly okBtn: HTMLButtonElement

  constructor(container: HTMLElement, options: ConfirmModalOptions) {
    super(container)
    this.setHtml(`
      <div class="modal-backdrop" data-modal-dismiss></div>
      <div
        class="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
      >
        <h2 id="confirm-title" class="modal-title"></h2>
        <div class="modal-actions">
          <button
            type="button"
            id="confirm-cancel"
            class="modal-icon-btn modal-icon-btn--cancel"
            aria-label="${t('confirmCancel')}"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M6.5 6.5l11 11M17.5 6.5l-11 11"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
              />
            </svg>
          </button>
          <button
            type="button"
            id="confirm-ok"
            class="modal-icon-btn modal-icon-btn--ok"
            aria-label="${t('confirmOk')}"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M5.5 12.5l4.2 4.2L18.5 7.5"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
    `)

    this.titleEl = this.find('#confirm-title').get(0) as HTMLElement
    this.okBtn = this.find('#confirm-ok').get(0) as HTMLButtonElement

    this.listen('click', '[data-modal-dismiss]', () => options.onCancel())
    this.listen('click', '#confirm-cancel', () => options.onCancel())
    this.listen('click', '#confirm-ok', () => options.onConfirm())
  }

  open(title: string): void {
    this.titleEl.textContent = title
    this.container.classList.remove('hidden')
    this.container.setAttribute('aria-hidden', 'false')
    this.okBtn.focus()
  }

  close(): void {
    this.container.classList.add('hidden')
    this.container.setAttribute('aria-hidden', 'true')
  }
}
