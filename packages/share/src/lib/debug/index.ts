import 'luna-color-picker/css'
import 'luna-param-panel/css'
import 'luna-performance-monitor/css'
import ParamPanel from 'luna-param-panel'
import PerformanceMonitor from 'luna-performance-monitor'
import { MeshBasicMaterial, type Scene } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import './debug.css'

export { GpuProfile, type GpuProfileOptions } from './gpuProfile'

export function isDev(): boolean {
  return import.meta.env.DEV
}

const REFRESH_MS = 250
const MONITOR_HEIGHT = 48

export type DiagnosticsOptions = {
  renderer: WebGPURenderer
  fps?: () => number
  /** Override the default development-only availability. */
  enabled?: boolean
}

/** A Tab-controlled diagnostics panel extending luna-param-panel. */
export class DiagnosticsPanel extends ParamPanel {
  private readonly monitors: PerformanceMonitor[] = []
  private readonly statsUpdaters = new Set<() => void>()
  private readonly cleanups: Array<() => void> = []
  private raf = 0
  private frames = 0
  private latestFps = 0
  private windowStart = performance.now()

  constructor(
    container: HTMLElement,
    private readonly config: DiagnosticsOptions,
  ) {
    super(document.createElement('div'), {
      title: 'Diagnostics',
      theme: 'dark',
    })
    this.container.classList.add('tinker-diagnostics')
    this.container.style.display = 'none'
    const monitorList = document.createElement('div')
    monitorList.className = 'diagnostics-monitors'

    this.addHtml(monitorList)
    this.initMonitors(monitorList)
    this.addStats(() => {
      const { renderer } = this.config
      const { width, height } = renderer.domElement
      return [
        [
          'buffer',
          `${width}x${height} @${Number(renderer.getPixelRatio().toFixed(2))}x`,
        ],
      ]
    })

    if (config.enabled ?? isDev()) {
      container.appendChild(this.container)
      window.addEventListener('keydown', this.onKeyDown)
      if (!config.fps) this.startRaf()
    }
  }

  /** Add a live key-value readout refreshed while the panel is visible. */
  addStats(getRows: () => Array<[string, string]>): () => void {
    const el = document.createElement('div')
    el.className = 'diagnostics-rows'
    const item = this.addHtml(el)
    const update = () => {
      el.replaceChildren(
        ...getRows().flatMap(([k, v]) => {
          const label = document.createElement('span')
          label.className = 'diagnostics-row-label'
          label.textContent = k
          const value = document.createElement('span')
          value.className = 'diagnostics-row-value'
          value.textContent = v
          return [label, value]
        }),
      )
    }
    this.statsUpdaters.add(update)
    if (this.container.style.display !== 'none') update()
    return () => {
      this.statsUpdaters.delete(update)
      item.destroy()
    }
  }

  /** Add a wireframe display mode control scoped to the given scene. */
  addWireframe(scene: Scene): void {
    const state = { wireframe: 'off' }
    const binding = this.add(state, 'wireframe', {
      label: 'Wireframe',
      options: {
        Off: 'off',
        'Shaded wireframe': 'shaded',
        Wireframe: 'wireframe',
      },
    })
    const wireMaterial = new MeshBasicMaterial({
      wireframe: true,
      color: '#d1d5db',
      depthTest: true,
    })
    const { renderer } = this.config
    const originalRender = renderer.render
    renderer.render = (s, camera) => {
      if (s !== scene || state.wireframe === 'off') {
        return originalRender.call(renderer, s, camera)
      }
      const prevOverride = scene.overrideMaterial
      if (state.wireframe === 'wireframe') {
        scene.overrideMaterial = wireMaterial
        try {
          return originalRender.call(renderer, s, camera)
        } finally {
          scene.overrideMaterial = prevOverride
        }
      }
      originalRender.call(renderer, s, camera)
      const prevAutoClear = renderer.autoClear
      renderer.autoClear = false
      scene.overrideMaterial = wireMaterial
      try {
        originalRender.call(renderer, s, camera)
      } finally {
        scene.overrideMaterial = prevOverride
        renderer.autoClear = prevAutoClear
      }
    }
    this.cleanups.push(() => {
      renderer.render = originalRender
      wireMaterial.dispose()
      binding.destroy()
    })
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    this.stopRaf()
    for (const cleanup of this.cleanups) cleanup()
    this.cleanups.length = 0
    for (const monitor of this.monitors) monitor.destroy()
    this.monitors.length = 0
    this.statsUpdaters.clear()
    super.destroy()
    this.container.remove()
  }

  private startRaf(): void {
    if (this.raf) return
    this.frames = 0
    this.windowStart = performance.now()
    this.raf = requestAnimationFrame(this.draw)
  }

  private stopRaf(): void {
    if (!this.raf) return
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  private initMonitors(monitorList: HTMLElement): void {
    const { renderer } = this.config
    const specs = [
      {
        title: 'fps',
        color: '#a4e8ad',
        smooth: true,
        data: () => Number((this.config.fps?.() ?? this.latestFps).toFixed(1)),
      },
      {
        title: 'draws',
        color: '#a8eaff',
        smooth: false,
        data: () => renderer.info.render.drawCalls,
      },
      {
        title: 'tris',
        unit: 'k',
        color: '#ffd28a',
        smooth: false,
        data: () => Math.round(renderer.info.render.triangles / 1000),
      },
    ]
    for (const spec of specs) {
      const host = document.createElement('div')
      monitorList.appendChild(host)
      this.monitors.push(
        new PerformanceMonitor(host, {
          ...spec,
          height: MONITOR_HEIGHT,
          theme: 'dark',
        }),
      )
    }
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== 'Tab') return
    const target = event.target as HTMLElement | null
    if (
      target &&
      this.container.contains(target) &&
      (target.matches('input, textarea, select') || target.isContentEditable)
    )
      return
    event.preventDefault()
    if (event.repeat) return
    const show = this.container.style.display === 'none'
    if (show) {
      this.container.style.display = 'block'
      for (const update of this.statsUpdaters) update()
      for (const monitor of this.monitors) monitor.start()
      this.startRaf()
    } else {
      for (const monitor of this.monitors) monitor.stop()
      if (this.config.fps) this.stopRaf()
      this.container.style.display = 'none'
    }
  }

  private draw = () => {
    this.raf = requestAnimationFrame(this.draw)
    this.frames++
    const now = performance.now()
    const elapsed = now - this.windowStart
    if (elapsed < REFRESH_MS) return
    this.latestFps = (this.frames * 1000) / elapsed
    this.frames = 0
    this.windowStart = now
    if (this.container.style.display === 'none') return
    for (const update of this.statsUpdaters) update()
  }
}
