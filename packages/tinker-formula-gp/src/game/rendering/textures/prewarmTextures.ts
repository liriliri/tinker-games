import { assets } from 'tinker-share/lib/models/assets'
import {
  FIXED_TEXTURE_JOBS,
  getTextureJob,
  releaseBakedTexture,
  type BakedTexture,
  type TextureRequest,
} from './textureJobs'

export type TextureReply = { result: BakedTexture } | { error: string }

interface QueuedTexture {
  request: TextureRequest
  job: ReturnType<typeof getTextureJob>
  done(): void
}

class TextureBaker {
  private readonly pending: QueuedTexture[] = []
  private readonly tasks = new Map<string, Promise<void>>()
  private readonly workers = new Map<Worker, QueuedTexture | undefined>()
  private closed = false
  private workerFailed = false

  private startWorkers(): void {
    const count = Math.min(
      this.pending.length,
      navigator.hardwareConcurrency >= 4 ? 2 : 1,
    )
    for (let i = 0; i < count; i++) {
      try {
        const worker = new Worker(
          new URL('./texture.worker.ts', import.meta.url),
          { type: 'module' },
        )
        this.workers.set(worker, undefined)
        worker.onmessage = ({ data }: MessageEvent<TextureReply>) => {
          const entry = this.workers.get(worker)
          try {
            if (entry && 'result' in data) entry.job.install(data.result)
            if (entry && 'error' in data)
              console.warn(
                `[formula] texture bake failed for ${entry.job.key}`,
                data.error,
              )
          } catch (error) {
            console.warn('[formula] texture preparation failed', error)
          } finally {
            if ('result' in data) releaseBakedTexture(data.result)
            if (this.workers.has(worker)) {
              entry?.done()
              this.workers.set(worker, undefined)
              this.dispatch()
            }
          }
        }
        worker.onerror = (error) => this.retire(worker, error)
        worker.onmessageerror = (error) => this.retire(worker, error)
      } catch (error) {
        console.warn('[formula] unable to start texture worker', error)
        this.workerFailed = this.workers.size === 0
        break
      }
    }
  }

  enqueue(
    requests: TextureRequest[],
    priority = false,
    progress?: (completed: number, total: number) => void,
  ): Promise<void> {
    if (this.closed || this.workerFailed || typeof Worker === 'undefined')
      return Promise.resolve()
    const batch: QueuedTexture[] = []
    const jobs = requests.map((request) => {
      const job = getTextureJob(request)
      if (assets.has(job.key)) return Promise.resolve()
      const existing = this.tasks.get(job.key)
      if (existing) {
        if (priority) {
          const index = this.pending.findIndex(
            (entry) => entry.job.key === job.key,
          )
          if (index >= 0) batch.push(...this.pending.splice(index, 1))
        }
        return existing
      }
      const ready = new Promise<void>((done) =>
        batch.push({ request, job, done }),
      )
      this.tasks.set(job.key, ready)
      return ready
    })
    if (priority) this.pending.unshift(...batch)
    else this.pending.push(...batch)
    if (this.pending.length && !this.workers.size) this.startWorkers()
    if (this.workers.size) this.dispatch()
    else this.finishPending()
    if (!progress) return Promise.all(jobs).then(() => {})
    let completed = 0
    progress(completed, jobs.length)
    return Promise.all(
      jobs.map((job) => job.then(() => progress(++completed, jobs.length))),
    ).then(() => {})
  }

  private dispatch(): void {
    if (
      !this.pending.length &&
      !Array.from(this.workers.values()).some(Boolean)
    ) {
      for (const worker of this.workers.keys()) worker.terminate()
      this.workers.clear()
      return
    }
    for (const [worker, current] of this.workers) {
      if (current || !this.pending.length) continue
      const next = this.pending.shift()!
      this.workers.set(worker, next)
      try {
        worker.postMessage(next.request)
      } catch (error) {
        this.retire(worker, error)
      }
    }
  }

  private retire(worker: Worker, error: unknown): void {
    console.warn('[formula] texture worker failed', error)
    worker.terminate()
    this.workers.get(worker)?.done()
    this.workers.delete(worker)
    if (this.workers.size) this.dispatch()
    else {
      this.workerFailed = true
      this.finishPending()
    }
  }

  private finishPending(): void {
    for (const task of this.pending.splice(0)) task.done()
  }

  dispose(): void {
    this.closed = true
    for (const [worker, current] of this.workers) {
      worker.terminate()
      current?.done()
    }
    this.workers.clear()
    this.finishPending()
  }
}

function textureBaker(): TextureBaker {
  return assets.get(
    'texture-baker',
    () => new TextureBaker(),
    (baker) => baker.dispose(),
  )
}

const TITLE_KEYS = new Set([
  'livery/bodySurface',
  'mat:flakeNormal',
  'wheels/tyremaps/soft',
  'tex:controls/gear/1',
  'tyre rubber',
  'aluminium',
  'titanium',
  'brakes',
])

export function prewarmTitleTextures(
  driver: number,
  livery: number,
): Promise<void> {
  const requests: TextureRequest[] = FIXED_TEXTURE_JOBS.flatMap(
    ({ key }, index) => (TITLE_KEYS.has(key) ? [index] : []),
  )
  requests.unshift({ driver, livery })
  return textureBaker().enqueue(requests, true)
}

export function prewarmTextures(
  player?: { driver: number; livery: number },
  progress?: (completed: number, total: number) => void,
): Promise<void> {
  const baker = textureBaker()
  const requests: TextureRequest[] = FIXED_TEXTURE_JOBS.map((_, index) => index)
  if (player) {
    void baker.enqueue([player], true)
    if (player.livery) requests.push(player)
  }
  return baker.enqueue(requests, false, progress)
}

export function prewarmPlayerLivery(
  driver: number,
  livery: number,
): Promise<void> {
  return textureBaker().enqueue([{ driver, livery }], true)
}
