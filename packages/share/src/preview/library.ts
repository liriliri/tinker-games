import type { Model } from './models'

export type Catalog = 'Models' | 'Materials' | 'Shaders'
type Item = Model & { button: HTMLButtonElement; catalog: Catalog }

function branch(parent: HTMLElement, label: string) {
  const details = document.createElement('details')
  const summary = document.createElement('summary')
  const count = document.createElement('span')
  summary.append(label, count)
  details.append(summary)
  parent.append(details)
  details.open = true
  let expanded = true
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

export function library<T extends Item>(
  nav: HTMLElement,
  entries: T[],
  initial: T,
  select: (item: T) => void,
) {
  const input = nav.querySelector('input')!
  const empty = nav.querySelector('p')!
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
    current.button.scrollIntoView({ block: 'nearest' })
  }
  for (const tab of tabs) {
    const items = entries.filter((item) => item.catalog === tab.textContent)
    groups(nav, items, tab.textContent === 'Models' ? 'category' : 'group')
    let last = items.includes(initial) ? initial : items[0]
    tab.onclick = () => {
      if (items.includes(current)) return
      current = last
      switchTo()
      select(last)
    }
    for (const item of items)
      item.button.onclick = () => {
        current = last = item
        select(item)
      }
  }
  function filter() {
    const terms = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
    for (const entry of entries)
      entry.button.hidden =
        entry.catalog !== current.catalog ||
        !terms.every((term) => entry.search.includes(term))
    for (const branch of branches)
      branch.filter(
        branch.items.filter((item) => !item.button.hidden).length,
        !!terms.length,
      )
    empty.hidden = entries.some((item) => !item.button.hidden)
  }
  input.oninput = filter
  switchTo()
}
