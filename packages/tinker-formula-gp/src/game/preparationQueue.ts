import type {
  PreparationJob,
  PreparationReply,
  PreparationResult,
} from './preparationTypes'

interface PendingJob {
  job: PreparationJob
  priority: number
  resolve(result: PreparationResult): void
  reject(error: Error): void
}

const pending: PendingJob[] = []
let worker: Worker | undefined
let active: PendingJob | undefined
let workerUnavailable = false

function retire(): void {
  worker?.terminate()
  worker = undefined
  workerUnavailable = true
  const error = new Error('Formula GP preparation worker unavailable')
  active?.reject(error)
  active = undefined
  for (const entry of pending.splice(0)) entry.reject(error)
}

function startWorker(): Worker {
  const instance = new Worker(
    new URL('./preparation.worker.ts', import.meta.url),
    {
      type: 'module',
    },
  )
  instance.onmessage = ({ data }: MessageEvent<PreparationReply>) => {
    const entry = active
    active = undefined
    if ('result' in data) entry?.resolve(data.result)
    else entry?.reject(new Error(data.error))
    dispatch()
  }
  instance.onerror = retire
  instance.onmessageerror = retire
  return instance
}

function dispatch(): void {
  if (active || !pending.length) return
  try {
    worker ??= startWorker()
  } catch {
    retire()
    return
  }
  let best = 0
  for (let i = 1; i < pending.length; i++) {
    if (pending[i].priority > pending[best].priority) best = i
  }
  const entry = (active = pending.splice(best, 1)[0])
  try {
    worker.postMessage(entry.job)
  } catch (error) {
    active = undefined
    entry.reject(error instanceof Error ? error : new Error(String(error)))
    queueMicrotask(dispatch)
  }
}

export function enqueuePreparation<K extends PreparationJob['kind']>(
  job: PreparationJob & { kind: K },
  priority = 0,
): {
  ready: Promise<Extract<PreparationResult, { kind: K }>>
  prioritize(priority: number): void
  cancelQueued(): void
} {
  let entry: PendingJob | undefined
  const ready = new Promise<PreparationResult>((resolve, reject) => {
    if (workerUnavailable || typeof Worker === 'undefined') {
      reject(new Error('Formula GP preparation worker unavailable'))
      return
    }
    entry = { job, priority, resolve, reject }
    pending.push(entry)
    queueMicrotask(dispatch)
  }).then((result) => {
    if (result.kind !== job.kind)
      throw new Error('Unexpected Formula GP preparation result')
    return result as Extract<PreparationResult, { kind: K }>
  })

  return {
    ready,
    prioritize(nextPriority) {
      if (entry) entry.priority = Math.max(entry.priority, nextPriority)
    },
    cancelQueued() {
      if (!entry) return
      const index = pending.indexOf(entry)
      if (index < 0) return
      pending.splice(index, 1)
      entry.reject(new Error('Formula GP preparation was cancelled'))
    },
  }
}
