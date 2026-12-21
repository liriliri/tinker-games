import type {
  TextureDefinition,
  TextureOptions,
  TextureResult,
  TextureSpec,
} from '../../textures/types'
import { textureAnisotropy } from '../../textures/share/surface'
import {
  unpackTextureResult,
  type PackedTextureResult,
} from '../../textures/share/textureResult'
import { closeTexturePixels } from './textureTransfer'

export interface TextureRequest {
  id: number
  recipe: string
  options?: TextureOptions
  anisotropy: number
}

export type TextureReply =
  { id: number; packed: PackedTextureResult } | { id: number; error: string }

interface BakedTexture<Result = TextureResult> {
  result: Result
  dispose(): void
}

let worker: Worker | undefined
let nextId = 0
let workerFailed = false
const pending = new Map<
  number,
  {
    resolve(value: BakedTexture): void
    reject(error: unknown): void
  }
>()

function getWorker(): Worker {
  if (worker) return worker
  const active = new Worker(
    new URL('../../textures/texture.worker.ts', import.meta.url),
    {
      type: 'module',
    },
  )
  worker = active
  active.onmessage = ({ data }: MessageEvent<TextureReply>) => {
    const task = pending.get(data.id)
    pending.delete(data.id)
    if ('error' in data) {
      task?.reject(new Error(data.error))
      return
    }
    try {
      if (task) task.resolve(unpackTextureResult(data.packed))
    } catch (error) {
      task?.reject(error)
    } finally {
      data.packed.textures.forEach(closeTexturePixels)
    }
  }
  function fail(error: Event) {
    active.terminate()
    worker = undefined
    workerFailed = true
    for (const task of pending.values()) task.reject(error)
    pending.clear()
  }
  active.onerror = fail
  active.onmessageerror = fail
  return active
}

export async function bakeTexture<Recipe extends TextureSpec>(
  recipe: TextureDefinition<Recipe>,
  options?: Parameters<Recipe['create']>[0],
): Promise<BakedTexture<ReturnType<Recipe['create']>>> {
  type Result = ReturnType<Recipe['create']>
  if (!workerFailed && typeof Worker !== 'undefined') {
    try {
      const active = getWorker()
      const id = nextId++
      const request: TextureRequest = {
        id,
        recipe: recipe.id,
        options,
        anisotropy: textureAnisotropy,
      }
      return (await new Promise<BakedTexture>((resolve, reject) => {
        pending.set(id, { resolve, reject })
        try {
          active.postMessage(request)
        } catch (error) {
          pending.delete(id)
          reject(error)
        }
      })) as BakedTexture<Result>
    } catch (error) {
      if (!worker) workerFailed = true
      console.warn(`Texture worker failed for ${recipe.id}`, error)
    }
  }
  const result = recipe.create(options) as Result
  return { result, dispose: () => recipe.dispose(result) }
}
