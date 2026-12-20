import Component from 'licia/Component'

/** Shares focus and activation behavior across the three menus. */
export class MenuPanel extends Component {
  private readonly items: HTMLElement[]
  protected focusIndex = 0

  constructor(container: HTMLElement, template: string) {
    super(container)
    this.setHtml(template)
    this.items = Array.from(container.querySelectorAll('.fc-option'))
    this.items.forEach((item, index) => {
      item.addEventListener('mouseenter', () => this.setFocus(index))
    })
  }

  show() {
    this.container.hidden = false
    this.setFocus(0)
  }

  hide() {
    this.container.hidden = true
    this.items[this.focusIndex]?.classList.remove('is-focused')
  }

  moveFocus(delta: number) {
    this.setFocus(this.focusIndex + delta)
  }

  confirm() {
    this.items[this.focusIndex]?.querySelector('button')?.click()
  }

  protected setFocus(index: number) {
    const count = this.items.length
    this.focusIndex = ((index % count) + count) % count
    this.items.forEach((item, index) => {
      item.classList.toggle('is-focused', index === this.focusIndex)
    })
  }
}
