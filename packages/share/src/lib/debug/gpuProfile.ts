import download from 'licia/download'
import type { WebGLRenderer } from 'three'

export interface GpuProfileOptions {
  trackGroup: string
  filenamePrefix: string
}

interface TimerQueryExtension {
  TIME_ELAPSED_EXT: number
  GPU_DISJOINT_EXT: number
}

interface Sample {
  name: string
  query: WebGLQuery
  submittedAt: number
}

const FRAME_STRIDE = 6
const MAX_PENDING = 64
const MAX_SAMPLES_PER_PASS = 120

export class GpuProfile {
  private readonly gl: WebGL2RenderingContext
  private readonly timer: TimerQueryExtension | null
  private readonly pending: Sample[] = []
  private readonly results = new Map<string, number[]>()
  private active?: Sample
  private frame = 0
  enabled = false
  sampling = false

  constructor(
    renderer: WebGLRenderer,
    private readonly options: GpuProfileOptions,
  ) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2')
  }

  get supported(): boolean {
    return this.timer !== null
  }

  setEnabled(enabled: boolean): void {
    if (!this.timer || enabled === this.enabled) return
    if (enabled) {
      this.results.clear()
      this.frame = 0
    } else {
      this.poll()
      const passes = Array.from(this.results, ([pass, times]) => {
        const sorted = [...times].sort((a, b) => a - b)
        const percentile = (p: number) =>
          Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(2))
        return {
          pass,
          samples: sorted.length,
          p50Ms: percentile(0.5),
          p90Ms: percentile(0.9),
        }
      })
      this.dispose()
      const capturedAt = new Date().toISOString()
      const filename = `${this.options.filenamePrefix}-${capturedAt.replaceAll(':', '-')}.json`
      download(
        JSON.stringify({ capturedAt, passes }, null, 2),
        filename,
        'application/json',
      )
    }
    this.enabled = enabled
  }

  beginFrame(): void {
    if (!this.enabled) return
    this.poll()
    this.sampling =
      !this.gl.isContextLost() &&
      this.frame++ % FRAME_STRIDE === 0 &&
      this.pending.length < MAX_PENDING
  }

  stage(name: string): void {
    const timer = this.timer
    if (!this.sampling || !timer) return
    this.endStage()
    if (this.pending.length >= MAX_PENDING) return
    const query = this.gl.createQuery()
    if (!query) return
    this.gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
    this.active = { name, query, submittedAt: performance.now() }
  }

  endFrame(): void {
    this.endStage()
    this.sampling = false
  }

  dispose(): void {
    this.endFrame()
    this.enabled = false
    this.discardPending()
  }

  private endStage(): void {
    if (!this.active || !this.timer) return
    this.gl.endQuery(this.timer.TIME_ELAPSED_EXT)
    this.pending.push(this.active)
    this.active = undefined
  }

  private discardPending(): void {
    for (const { query } of this.pending) this.gl.deleteQuery(query)
    this.pending.length = 0
  }

  private poll(): void {
    const timer = this.timer
    if (!timer || !this.pending.length) return
    const gl = this.gl
    if (gl.isContextLost() || gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      this.discardPending()
      return
    }
    while (this.pending.length) {
      const { name, query, submittedAt } = this.pending[0]
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return
      const duration =
        Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6
      gl.deleteQuery(query)
      this.pending.shift()
      if (!Number.isFinite(duration) || duration <= 0) continue

      const times = this.results.get(name) ?? []
      times.push(duration)
      if (times.length > MAX_SAMPLES_PER_PASS) times.shift()
      this.results.set(name, times)
      // A timer query reports elapsed GPU time. The bar starts at CPU
      // submission so it can be located in the originating frame.
      performance.measure(name, {
        start: submittedAt,
        duration,
        detail: {
          gpuMs: duration,
          anchor: 'CPU submission',
          devtools: {
            dataType: 'track-entry',
            trackGroup: this.options.trackGroup,
            track: name,
          },
        },
      })
      performance.clearMeasures(name)
    }
  }
}
