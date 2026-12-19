import type { Model } from './models'

type Item = Model & { button: HTMLButtonElement }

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
  const models = entries.filter((item) => item.category !== 'Materials')
  const materials = entries.filter((item) => item.category === 'Materials')
  groups(nav, models, 'category')
  groups(nav, materials, 'group')
  const tabs = nav.querySelectorAll<HTMLButtonElement>('#catalog button')
  let current = initial
  function switchTo(samples: boolean) {
    tabs.forEach((tab, index) =>
      tab.setAttribute('aria-pressed', String(index === Number(samples))),
    )
    const label = samples ? 'materials' : 'models'
    input.placeholder = 'Search ' + label
    input.setAttribute('aria-label', input.placeholder)
    empty.textContent = 'No matching ' + label
    input.value = ''
    filter()
    current.button.scrollIntoView({ block: 'nearest' })
  }
  for (const [index, items] of [models, materials].entries()) {
    let last = items.includes(initial) ? initial : items[0]
    tabs[index].onclick = () => {
      if (items.includes(current)) return
      current = last
      switchTo(index === 1)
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
        materials.includes(entry) !== materials.includes(current) ||
        !terms.every((term) => entry.search.includes(term))
    for (const branch of branches)
      branch.filter(
        branch.items.filter((item) => !item.button.hidden).length,
        !!terms.length,
      )
    empty.hidden = entries.some((item) => !item.button.hidden)
  }
  input.oninput = filter
  switchTo(materials.includes(initial))
}
