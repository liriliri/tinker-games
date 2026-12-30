import download from 'licia/download'
import type { Object3D, WebGLRenderer } from 'three'

export interface GpuProfileOptions {
  trackGroup: string
  filenamePrefix: string
  modelName?: (object: Object3D) => string
  frameContext?: () => Record<string, string | number>
  context?: () => Record<string, string | number>
}

interface TimerQueryExtension {
  TIME_ELAPSED_EXT: number
  GPU_DISJOINT_EXT: number
}

interface Submission {
  pass: string
  cpuMs: number
  drawCalls: number
  triangles: number
  programBinds: number
  matrix4Uploads: number
  matrix4ArrayUploads: number
  models?: Record<string, { drawCalls: number; triangles: number }>
}

interface Sample {
  name: string
  query: WebGLQuery
  submittedAt: number
}

const FRAME_STRIDE = 3
const WHOLE_FRAME = 'Whole frame'
const MAX_PENDING = 64
const MAX_SAMPLES_PER_PASS = 120

export class GpuProfile {
  private readonly gl: WebGL2RenderingContext
  private readonly timer: TimerQueryExtension | null
  private readonly pending: Sample[] = []
  private readonly results = new Map<string, number[]>()
  private readonly stages: string[] = []
  private readonly frameTimes: number[] = []
  private readonly submissions: {
    frame: number
    callbackMs?: number
    nextCallbackGapMs?: number
    context: Record<string, string | number>
    passes: Submission[]
  }[] = []
  private callbackStart?: number
  private sampledEnd?: number
  private submission?: Submission
  private restoreCounters?: () => void
  private active?: Sample
  private frame = 0
  private stageIndex = 0
  private selectedStage?: string
  private lastFrameAt?: number
  enabled = false
  sampling = false

  constructor(
    private readonly renderer: WebGLRenderer,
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
      this.submissions.length = 0
      this.frame = 0
      this.stageIndex = 0
      this.stages.length = 0
      this.frameTimes.length = 0
      this.lastFrameAt = undefined
      this.callbackStart = undefined
      this.sampledEnd = undefined
    } else {
      this.poll()
      const passes = Array.from(this.results, ([pass, times]) => ({
        pass,
        ...this.summarize(times),
      }))
      const frames = this.summarize(this.frameTimes)
      const context = this.options.context?.()
      const resolution = {
        width: this.gl.drawingBufferWidth,
        height: this.gl.drawingBufferHeight,
      }
      this.dispose()
      const capturedAt = new Date().toISOString()
      const filename = `${this.options.filenamePrefix}-${capturedAt.replaceAll(':', '-')}.json`
      download(
        JSON.stringify(
          {
            capturedAt,
            resolution,
            context,
            frames,
            passes,
            submissions: this.submissions,
          },
          null,
          2,
        ),
        filename,
        'application/json',
      )
    }
    this.enabled = enabled
  }

  // Called at rAF entry, before simulation. The gap also includes browser
  // scheduling and other tasks, so it is not a measure of GPU wait time.
  markAnimationFrame(): void {
    const now = performance.now()
    if (this.sampledEnd !== undefined) {
      const last = this.submissions[this.submissions.length - 1]
      last.nextCallbackGapMs = Number((now - this.sampledEnd).toFixed(3))
      this.sampledEnd = undefined
    }
    this.callbackStart = now
  }

  beginFrame(): void {
    if (!this.enabled) return
    this.poll()
    const now = performance.now()
    if (this.lastFrameAt !== undefined) {
      this.frameTimes.push(now - this.lastFrameAt)
      if (this.frameTimes.length > 600) this.frameTimes.shift()
    }
    this.lastFrameAt = now
    const frame = this.frame++
    this.sampling =
      !this.gl.isContextLost() &&
      frame % FRAME_STRIDE === 0 &&
      this.pending.length < MAX_PENDING
    if (!this.sampling) return

    if (this.options.frameContext && !this.renderer.info.autoReset) {
      this.startCounters(frame, this.options.frameContext())
    }

    // Multiple GPU queries in one frame can split Metal render work and distort
    // the workload. Alternate whole-frame queries with one pass per sample.
    if (frame % (FRAME_STRIDE * 8) === 0) {
      this.selectedStage = WHOLE_FRAME
      this.beginStage(WHOLE_FRAME)
    } else {
      this.selectedStage = this.stages.length
        ? this.stages[this.stageIndex++ % this.stages.length]
        : undefined
    }
  }

  stage(name: string): void {
    if (!this.sampling) return
    if (this.restoreCounters) {
      this.finishSubmission()
      const { calls, triangles } = this.renderer.info.render
      this.submission = {
        pass: name,
        cpuMs: performance.now(),
        drawCalls: calls,
        triangles,
        programBinds: 0,
        matrix4Uploads: 0,
        matrix4ArrayUploads: 0,
      }
    }
    if (!this.stages.includes(name)) this.stages.push(name)
    if (this.selectedStage === WHOLE_FRAME) return
    const hadQuery = this.active !== undefined
    this.endStage()
    if (!hadQuery && name === this.selectedStage) this.beginStage(name)
  }

  // Instrument only sampled frames. Keep the original WebGL methods intact
  // during normal play and preserve the optional WebGL2 source range.
  private startCounters(
    frame: number,
    context: Record<string, string | number>,
  ) {
    this.submissions.push({ frame, context, passes: [] })
    if (this.submissions.length > 200) this.submissions.shift()
    const gl = this.gl
    // Classify a subset of samples; repeated parent walks affect submission timing.
    const renderer = this.renderer
    const draw = renderer.renderBufferDirect
    const modelName = this.options.modelName
    const classify = modelName && frame % (FRAME_STRIDE * 4) === FRAME_STRIDE
    if (classify) {
      renderer.renderBufferDirect = (
        camera,
        scene,
        geometry,
        material,
        object,
        group,
      ) => {
        const info = renderer.info.render
        const { calls, triangles } = info
        draw.call(renderer, camera, scene, geometry, material, object, group)
        const pass = this.submission
        if (!pass || info.calls === calls) return
        const models = (pass.models ??= Object.create(null))
        const name = modelName(object)
        const stats = (models[name] ??= { drawCalls: 0, triangles: 0 })
        stats.drawCalls += info.calls - calls
        stats.triangles += info.triangles - triangles
      }
    }
    const matrix = gl.uniformMatrix4fv
    const program = gl.useProgram
    gl.uniformMatrix4fv = (location, transpose, data, offset, length) => {
      const pass = this.submission
      if (pass) {
        pass.matrix4Uploads++
        if (
          (length || ('length' in data ? data.length - (offset ?? 0) : 0)) > 16
        )
          pass.matrix4ArrayUploads++
      }
      if (offset === undefined) matrix.call(gl, location, transpose, data)
      else matrix.call(gl, location, transpose, data, offset, length)
    }
    gl.useProgram = (value) => {
      if (this.submission) this.submission.programBinds++
      program.call(gl, value)
    }
    this.restoreCounters = () => {
      if (classify) renderer.renderBufferDirect = draw
      gl.uniformMatrix4fv = matrix
      gl.useProgram = program
    }
  }

  private finishSubmission() {
    const pass = this.submission
    if (!pass) return
    const info = this.renderer.info.render
    pass.cpuMs = Number((performance.now() - pass.cpuMs).toFixed(3))
    pass.drawCalls = info.calls - pass.drawCalls
    pass.triangles = info.triangles - pass.triangles
    this.submissions[this.submissions.length - 1].passes.push(pass)
    this.submission = undefined
  }

  private beginStage(name: string): void {
    const timer = this.timer
    if (!timer) return
    const query = this.gl.createQuery()
    if (!query) return
    this.gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
    this.active = { name, query, submittedAt: performance.now() }
  }

  endFrame(): void {
    this.endStage()
    if (this.restoreCounters) {
      this.restoreCounters()
      this.restoreCounters = undefined
      this.finishSubmission()
      if (this.callbackStart !== undefined) {
        this.sampledEnd = performance.now()
        const last = this.submissions[this.submissions.length - 1]
        last.callbackMs = Number(
          (this.sampledEnd - this.callbackStart).toFixed(3),
        )
      }
    }
    this.sampling = false
  }

  dispose(): void {
    this.endFrame()
    this.enabled = false
    this.discardPending()
  }

  private summarize(times: readonly number[]) {
    const sorted = [...times].sort((a, b) => a - b)
    const percentile = (p: number) => {
      const ms = sorted[Math.ceil(sorted.length * p) - 1]
      return ms === undefined ? null : Number(ms.toFixed(2))
    }
    return {
      samples: sorted.length,
      p50Ms: percentile(0.5),
      p90Ms: percentile(0.9),
      p99Ms: percentile(0.99),
    }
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
