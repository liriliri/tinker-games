import Component from 'licia/Component'
import type { Model } from './models'

export type Catalog = 'Models' | 'Materials' | 'Shaders' | 'Scenes'
type Item = Model & { button: HTMLButtonElement; catalog: Catalog }

function branch(parent: HTMLElement, label: string) {
  const details = document.createElement('details')
  const summary = document.createElement('summary')
  const count = document.createElement('span')
  summary.append(label, count)
  details.append(summary)
  parent.append(details)
  let expanded = false
  let filtering = false
  return {
    details,
    filter(matches: number, searching: boolean) {
      count.textContent = String(matches)
      details.hidden = !matches
      if (searching && !filtering) expanded = details.open
      if (searching) details.open = true
      else if (filtering) details.open = expanded
      filtering = searching
    },
  }
}

export class Library<T extends Item> extends Component {
  constructor(
    nav: HTMLElement,
    entries: T[],
    initial: T,
    select: (item: T) => void,
  ) {
    super(nav)
    this.setHtml(`
      <header>
        <div id="catalog" role="group" aria-label="Catalog">
          <button aria-pressed="true">Models</button>
          <button aria-pressed="false">Materials</button>
          <button aria-pressed="false">Shaders</button>
          <button aria-pressed="false">Scenes</button>
        </div>
        <input
          type="search"
          placeholder="Search models"
          aria-label="Search models"
        />
      </header>
      <p role="status" hidden>No matching models</p>
    `)
    const input = this.find('input').get(0) as HTMLInputElement
    const empty = this.find('[role=status]').get(0) as HTMLElement
    const actions = new Map<HTMLButtonElement, () => void>()
    function groups(
      parent: HTMLElement,
      items: Item[],
      key: 'category' | 'group',
    ) {
      const buckets = new Map<string, Item[]>()
      for (const item of items) {
        const label = item[key]
        if (!buckets.has(label)) buckets.set(label, [])
        buckets.get(label)!.push(item)
      }
      for (const [label, items] of buckets) {
        const node = branch(parent, label)
        if (key === 'category') groups(node.details, items, 'group')
        else node.details.append(...items.map((item) => item.button))
        branches.push({ ...node, items })
      }
    }
    const branches: (ReturnType<typeof branch> & { items: Item[] })[] = []
    const tabs = nav.querySelectorAll<HTMLButtonElement>('#catalog button')
    let current = initial
    function switchTo() {
      tabs.forEach((tab) =>
        tab.setAttribute(
          'aria-pressed',
          String(tab.textContent === current.catalog),
        ),
      )
      const label = current.catalog.toLowerCase()
      input.placeholder = 'Search ' + label
      input.setAttribute('aria-label', input.placeholder)
      empty.textContent = 'No matching ' + label
      input.value = ''
      filter()
      let group = current.button.closest('details')
      while (group) {
        group.open = true
        group = group.parentElement?.closest('details') ?? null
      }
      current.button.scrollIntoView({ block: 'nearest' })
    }
    for (const tab of tabs) {
      const items = entries.filter((item) => item.catalog === tab.textContent)
      groups(nav, items, tab.textContent === 'Models' ? 'category' : 'group')
      let last = items.includes(initial) ? initial : items[0]
      actions.set(tab, () => {
        if (items.includes(current)) return
        current = last
        switchTo()
        select(last)
      })
      for (const item of items)
        actions.set(item.button, () => {
          current = last = item
          select(item)
        })
    }
    function filter() {
      const terms = input.value
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .filter(Boolean)
      let anyVisible = false
      for (const entry of entries) {
        const visible =
          entry.catalog === current.catalog &&
          terms.every((term) => entry.search.includes(term))
        entry.button.hidden = !visible
        if (visible) anyVisible = true
      }
      for (const branch of branches) {
        let matches = 0
        for (const item of branch.items) if (!item.button.hidden) matches++
        branch.filter(matches, !!terms.length)
      }
      empty.hidden = anyVisible
    }
    this.listen(
      'click',
      'button',
      (event: { curTarget: HTMLButtonElement }) => {
        actions.get(event.curTarget)?.()
      },
    )
    this.listen('input', 'input', filter)
    switchTo()
  }
}

export function createThumbnail(name: string) {
  const thumbnail = document.createElement('canvas')
  thumbnail.width = 100
  thumbnail.height = 72
  const button = document.createElement('button')
  button.append(thumbnail, name)
  return { button, thumbnail }
}
