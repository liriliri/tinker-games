import download from 'licia/download'
import { WebGPUCoordinateSystem } from 'three'
import type { FormulaRenderer } from './renderer'

interface TimestampBackend {
  trackTimestamp: boolean
  hasTimestampQuery(uid: string): boolean
  getTimestamp(uid: string): number
  get(target: ReturnType<FormulaRenderer['getCanvasTarget']>): {
    descriptor?: { timestampWrites?: unknown }
  }
}

interface FrameSample {
  elapsedMs: number
  cpuRenderMs: number
  drawCalls: number
  triangles: number
  gpuRenderMs: number
  passes: { name: string; gpuMs: number }[]
}

const SAMPLE_INTERVAL_MS = 100

export class GpuProfile {
  readonly supported: boolean
  enabled = false
  lastSample?: FrameSample
  private readonly backend: TimestampBackend
  private readonly restoreInspector: () => void
  private readonly passes = new Map<string, string>()
  private samples: FrameSample[] = []
  private started = 0
  private frameStart = 0
  private nextSample = 0
  private pending?: Promise<void>
  private disposed = false

  constructor(
    private readonly renderer: FormulaRenderer,
    private readonly context: () => object,
  ) {
    this.backend = renderer.backend as unknown as TimestampBackend
    this.supported =
      renderer.coordinateSystem === WebGPUCoordinateSystem &&
      renderer.hasFeature('timestamp-query')

    const inspector = renderer.inspector
    const beginRender = inspector.beginRender
    inspector.beginRender = (uid, scene, camera, target) => {
      beginRender.call(inspector, uid, scene, camera, target)
      if (!this.backend.trackTimestamp) return
      const name = scene.name.startsWith('Shadow Map')
        ? scene.name
        : target?.texture.name || scene.name || 'Canvas'
      this.passes.set(uid, name)
    }
    this.restoreInspector = () => {
      inspector.beginRender = beginRender
    }
  }

  setEnabled(enabled: boolean): void {
    if (!this.supported || this.disposed || this.enabled === enabled) return
    this.enabled = enabled
    if (enabled) {
      this.samples = []
      this.lastSample = undefined
      this.started = performance.now()
      this.nextSample = this.started
    } else {
      void this.exportCapture(this.samples, this.pending)
    }
  }

  beginFrame(): void {
    if (!this.enabled || this.pending) return
    const now = performance.now()
    if (now < this.nextSample) return
    this.nextSample = now + SAMPLE_INTERVAL_MS
    this.frameStart = now
    this.backend.trackTimestamp = true
  }

  endFrame(cpuRenderMs: number, drawCalls: number, triangles: number): void {
    if (!this.backend.trackTimestamp) return
    const passes = [...this.passes]
    this.passes.clear()
    const samples = this.samples
    const elapsedMs = this.frameStart - this.started
    const resolved = this.renderer.resolveTimestampsAsync()
    this.stopQueries()
    this.pending = resolved
      .then(() => {
        if (this.disposed) return
        const timings = passes.flatMap(([uid, name]) =>
          this.backend.hasTimestampQuery(uid)
            ? [{ name, gpuMs: this.backend.getTimestamp(uid) }]
            : [],
        )
        if (!timings.length) return
        const sample = {
          elapsedMs,
          cpuRenderMs,
          drawCalls,
          triangles,
          gpuRenderMs: timings.reduce((total, pass) => total + pass.gpuMs, 0),
          passes: timings,
        }
        samples.push(sample)
        if (samples === this.samples) this.lastSample = sample
      })
      .catch((error) =>
        console.warn('[formula] GPU timestamp readback failed', error),
      )
      .finally(() => {
        this.pending = undefined
      })
  }

  private async exportCapture(
    samples: FrameSample[],
    pending: Promise<void> | undefined,
  ): Promise<void> {
    const capturedAt = new Date().toISOString()
    const context = this.context()
    const { width, height } = this.renderer.domElement
    await pending
    if (this.disposed) return
    download(
      JSON.stringify(
        { capturedAt, resolution: { width, height }, context, samples },
        null,
        2,
      ),
      `formula-gp-gpu-${capturedAt.replaceAll(':', '-')}.json`,
      'application/json',
    )
  }

  private stopQueries(): void {
    this.backend.trackTimestamp = false
    // Three r185 reuses the canvas pass descriptor without resetting it.
    // Clear its timestamp writes before the next unprofiled frame.
    const canvas = this.backend.get(this.renderer.getCanvasTarget())
    if (canvas.descriptor) canvas.descriptor.timestampWrites = undefined
  }

  dispose(): void {
    this.disposed = true
    this.enabled = false
    if (this.supported) this.stopQueries()
    this.restoreInspector()
  }
}
