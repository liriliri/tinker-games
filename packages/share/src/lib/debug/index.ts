import Component from 'licia/Component'
import type { WebGLRenderer } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import './debug.css'

export { GpuProfile, type GpuProfileOptions } from './gpuProfile'

export function isDev(): boolean {
  return import.meta.env.DEV
}

const REFRESH_MS = 250

interface DiagnosticsControlBase {
  label: string
  disabled?: boolean
}

export type DiagnosticsControl = DiagnosticsControlBase &
  (
    | {
        type: 'toggle'
        getValue: () => boolean
        setValue: (value: boolean) => void
        text?: (value: boolean) => string
      }
    | {
        type: 'select'
        choices: readonly { label: string; value: string }[]
        getValue: () => string
        setValue: (value: string) => void
      }
  )

export type DiagnosticsOptions = {
  renderer: WebGLRenderer | WebGPURenderer
  fps?: () => number
  rows?: () => Array<[string, string]>
  /** Override the default development-only availability. */
  enabled?: boolean
  controls?: readonly DiagnosticsControl[]
}

type ControlElement = HTMLButtonElement | HTMLSelectElement
type ControlBinding = { change: () => void; refresh: () => void }

/** A Tab-controlled renderer readout with game-owned control values. */
export class DiagnosticsPanel extends Component {
  private readonly readout = document.createElement('div')
  private readonly toolbar = document.createElement('div')
  private readonly bindings = new Map<ControlElement, ControlBinding>()
  private raf = 0
  private frames = 0
  private windowStart = performance.now()

  constructor(
    container: HTMLElement,
    private readonly config: DiagnosticsOptions,
  ) {
    super(document.createElement('div'))
    this.container.className = 'tinker-diagnostics'
    this.container.style.display = 'none'
    this.toolbar.className = 'diagnostics-toolbar'
    this.readout.className = 'diagnostics-rows'
    this.container.append(this.readout, this.toolbar)
    this.listen('click', 'button', this.onControlChange)
    this.listen('change', 'select', this.onControlChange)
    for (const control of config.controls ?? []) this.addControl(control)

    if (config.enabled ?? isDev()) {
      container.appendChild(this.container)
      window.addEventListener('keydown', this.onKeyDown)
      this.raf = requestAnimationFrame(this.draw)
    }
  }

  /** Add a control and return a function that removes it. */
  addControl(control: DiagnosticsControl): () => void {
    let element: ControlElement
    let binding: ControlBinding
    const item = document.createElement('div')
    item.className = 'diagnostics-row'
    const label = document.createElement('span')
    label.textContent = control.label

    if (control.type === 'toggle') {
      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('aria-label', control.label)
      element = button
      binding = {
        change: () => control.setValue(!control.getValue()),
        refresh: () => {
          const value = control.getValue()
          button.setAttribute('aria-pressed', String(value))
          button.textContent = control.text?.(value) ?? (value ? 'on' : 'off')
        },
      }
    } else {
      const select = document.createElement('select')
      for (const choice of control.choices) {
        select.add(new Option(choice.label, choice.value))
      }
      select.setAttribute('aria-label', control.label)
      element = select
      binding = {
        change: () => control.setValue(select.value),
        refresh: () => {
          select.value = control.getValue()
        },
      }
    }

    element.disabled = control.disabled ?? false
    binding.refresh()
    this.bindings.set(element, binding)
    item.append(label, element)
    this.toolbar.appendChild(item)
    return () => {
      this.bindings.delete(element)
      item.remove()
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    cancelAnimationFrame(this.raf)
    this.bindings.clear()
    super.destroy()
    this.container.remove()
  }

  private onControlChange = (event: { curTarget: ControlElement }) => {
    const element = event.curTarget
    const binding = this.bindings.get(element)
    if (!binding || element.disabled) return
    binding.change()
    binding.refresh()
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== 'Tab') return
    event.preventDefault()
    if (event.repeat) return
    const show = this.container.style.display === 'none'
    this.container.style.display = show ? 'grid' : 'none'
    if (show) this.refreshControls()
  }

  private refreshControls(): void {
    for (const binding of this.bindings.values()) binding.refresh()
  }

  private draw = () => {
    this.raf = requestAnimationFrame(this.draw)
    this.frames++
    const now = performance.now()
    const elapsed = now - this.windowStart
    if (elapsed < REFRESH_MS) return
    const fps = (this.frames * 1000) / elapsed
    this.frames = 0
    this.windowStart = now
    if (this.container.style.display === 'none') return

    const { renderer } = this.config
    const render = renderer.info.render
    const draws = 'drawCalls' in render ? render.drawCalls : render.calls
    const canvas = renderer.domElement
    const rows: Array<[string, string]> = [
      ['fps', (this.config.fps?.() ?? fps).toFixed(1)],
      ['draws', String(draws)],
      ['tris', `${(render.triangles / 1000).toFixed(0)}k`],
      [
        'buffer',
        `${canvas.width}x${canvas.height} @${Number(renderer.getPixelRatio().toFixed(2))}x`,
      ],
      ...(this.config.rows?.() ?? []),
    ]
    const cells = rows.flatMap(([label, value]) => {
      const name = document.createElement('span')
      const text = document.createElement('span')
      name.textContent = label
      text.textContent = value
      return [name, text]
    })
    this.readout.replaceChildren(...cells)
    this.refreshControls()
  }
}
