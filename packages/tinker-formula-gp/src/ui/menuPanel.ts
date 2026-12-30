import Component from 'licia/Component'
import lpad from 'licia/lpad'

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

/** `01 / 20` — the carousel counter both select screens show. */
export function renderCounter(index: number, total: number): string {
  return `${lpad(String(index + 1), 2, '0')} / ${lpad(String(total), 2, '0')}`
}

/** The `fs-head` block the select screens share. */
export function renderScreenHead(title: string, sub: string): string {
  return `<header class="fs-head">
          <div class="fs-title-wrap">
            <h2>${title}</h2>
            <span class="fs-rule"></span>
          </div>
          <div class="fs-sub">${sub}</div>
        </header>`
}

/** One prev/next chevron of a carousel. */
export function renderNavButton(
  action: string,
  label: string,
  direction: 'prev' | 'next',
): string {
  const path = direction === 'prev' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'
  return `<button type="button" class="track-nav track-nav-${direction}" data-act="${action}" aria-label="${label}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" /></svg>
          </button>`
}

/** Carousel dots, with `activeIndex` marked on. */
export function renderDots(
  entries: readonly { value: string | number; label: string }[],
  activeIndex: number,
): string {
  return entries
    .map(
      ({ value, label }, i) =>
        `<button type="button" class="track-dot${i === activeIndex ? ' on' : ''}" data-set="${value}" aria-label="${label}"></button>`,
    )
    .join('')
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
