import {
  prepareCircuitLayout,
  type PreparedCircuitLayout,
} from './circuitLayout'
import type { LayoutReply, LayoutRequest } from './circuitLayout.worker'
import type { TrackDefinition } from './types'

const cache = new WeakMap<TrackDefinition, Promise<PreparedCircuitLayout>>()
const pending = new Map<
  number,
  {
    resolve(layout: PreparedCircuitLayout): void
    reject(error: Error): void
  }
>()
let nextId = 0
let worker: Worker | undefined
let workerUnavailable = false

function startWorker(): Worker {
  const active = new Worker(
    new URL('./circuitLayout.worker.ts', import.meta.url),
    { type: 'module' },
  )
  active.onmessage = ({ data }: MessageEvent<LayoutReply>) => {
    const task = pending.get(data.id)
    pending.delete(data.id)
    if ('layout' in data) task?.resolve(data.layout)
    else task?.reject(new Error(data.error))
  }
  const fail = () => {
    if (worker !== active) return
    active.terminate()
    worker = undefined
    workerUnavailable = true
    for (const task of pending.values())
      task.reject(new Error('Circuit layout worker failed'))
    pending.clear()
  }
  active.onerror = fail
  active.onmessageerror = fail
  return active
}

/** Shares pending and completed layouts for each authored track definition. */
export function loadCircuitLayout(
  track: TrackDefinition,
): Promise<PreparedCircuitLayout> {
  const cached = cache.get(track)
  if (cached) return cached

  const task = Promise.resolve()
    .then(() => {
      if (workerUnavailable || typeof Worker === 'undefined')
        return prepareCircuitLayout(track)
      try {
        worker ??= startWorker()
      } catch {
        workerUnavailable = true
        return prepareCircuitLayout(track)
      }

      const active = worker
      const request: LayoutRequest = { id: nextId++, track }
      return new Promise<PreparedCircuitLayout>((resolve, reject) => {
        pending.set(request.id, { resolve, reject })
        try {
          active.postMessage(request)
        } catch (error) {
          pending.delete(request.id)
          reject(error)
        }
      }).catch(() => prepareCircuitLayout(track))
    })
    .catch((error) => {
      cache.delete(track)
      throw error
    })

  cache.set(track, task)
  return task
}
