import Component from 'licia/Component'

export class TouchStick extends Component {
  private readonly knob: HTMLElement
  private showFrame = 0

  constructor(container: HTMLElement) {
    super(container)
    this.setHtml(`
      <div class="touch-stick-ring touch-stick-ring--outer"></div>
      <div class="touch-stick-ring touch-stick-ring--inner"></div>
      <div class="touch-stick-cross"></div>
      <div class="touch-stick-knob"><span></span></div>
    `)
    this.knob = this.find('.touch-stick-knob').get(0) as HTMLElement
  }

  show(x: number, y: number) {
    this.hide()
    const { style } = this.container
    // Position while hidden so the stick does not jump mid-fade.
    style.transition = 'none'
    style.left = `${x}px`
    style.top = `${y}px`
    void this.container.offsetWidth
    style.removeProperty('transition')
    this.showFrame = requestAnimationFrame(() => {
      this.container.classList.add('is-active')
    })
  }

  hide() {
    cancelAnimationFrame(this.showFrame)
    this.container.classList.remove('is-active')
    this.setOffset(0, 0)
  }

  setOffset(x: number, y: number) {
    this.knob.style.transform = `translate(${x}px, ${y}px)`
  }

  destroy() {
    this.hide()
    super.destroy()
  }
}
