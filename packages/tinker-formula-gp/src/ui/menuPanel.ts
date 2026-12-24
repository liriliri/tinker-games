import Component from 'licia/Component'

export interface MenuActions {
  activate(action: string): void
  select(group: string, value: string, element: HTMLElement): void
  setVolume(value: number): void
}

export function renderOption(
  value: string | number,
  label: string,
  selected: boolean,
): string {
  return `<div class="opt${selected ? ' on' : ''}" data-set="${value}">${label}</div>`
}

export function renderMenuItem(
  title: string,
  action: string,
  desc?: string,
  selected = false,
): string {
  return `<div class="item${selected ? ' sel' : ''}" data-act="${action}"><span class="t">${title}</span>${desc === undefined ? '' : `<span class="d">${desc}</span>`}</div>`
}

export class MenuPanel extends Component {
  private readonly items: HTMLElement[]
  private focusIndex = 0

  constructor(container: HTMLElement, template: string, actions: MenuActions) {
    super(container)
    this.setHtml(template)
    this.items = Array.from(container.querySelectorAll<HTMLElement>('.item'))

    // Licia passes the matched element as `curTarget` on its event wrapper.
    this.listen(
      'click',
      '[data-set]',
      ({ curTarget }: { curTarget: HTMLElement }) => {
        const group =
          curTarget.closest<HTMLElement>('[data-group]')?.dataset.group
        const value = curTarget.dataset.set
        if (group && value !== undefined)
          actions.select(group, value, curTarget)
      },
    )

    this.listen(
      'click',
      '[data-act]',
      ({ curTarget }: { curTarget: HTMLElement }) => {
        const action = curTarget.dataset.act
        if (action) actions.activate(action)
      },
    )

    this.listen(
      'mousemove',
      '.item',
      ({ curTarget }: { curTarget: HTMLElement }) => {
        const index = this.items.indexOf(curTarget)
        if (index >= 0 && index !== this.focusIndex) this.setFocus(index)
      },
    )

    this.listen(
      'input',
      '[data-slider="volume"]',
      ({ curTarget }: { curTarget: HTMLInputElement }) => {
        curTarget.parentElement!.querySelector<HTMLElement>(
          '.val',
        )!.textContent = curTarget.value
        actions.setVolume(Number(curTarget.value) / 100)
      },
    )
  }

  get hasItems(): boolean {
    return this.items.length > 0
  }

  moveFocus(delta: number): void {
    const count = this.items.length
    if (count) this.setFocus((this.focusIndex + delta + count) % count)
  }

  confirm(index = this.focusIndex): void {
    this.items[index]?.click()
  }

  private setFocus(index: number): void {
    this.focusIndex = index
    this.items.forEach((item, i) => item.classList.toggle('sel', i === index))
  }
}
