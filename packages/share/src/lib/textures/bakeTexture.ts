import type {
  TextureDefinition,
  TextureOptions,
  TextureResult,
  TextureSpec,
} from '../../textures/types'
import { textureAnisotropy } from './surface'
import { unpackTextureResult, type PackedTextureResult } from './textureResult'
import { closeTexturePixels } from './textureTransfer'

export interface TextureRequest<Options = TextureOptions> {
  id: number
  recipe: string
  /** Recipe options, structured-cloned to the worker. */
  options?: Options
  anisotropy: number
}

export type TextureReply =
  { id: number; packed: PackedTextureResult } | { id: number; error: string }

export interface BakedTexture<Result = TextureResult> {
  result: Result
  dispose(): void
}

let nextId = 0
let workerFailed = false
const pending = new Map<
  number,
  {
    resolve(value: BakedTexture): void
    reject(error: unknown): void
  }
>()
const workers = new Map<() => Worker, Worker>()

function getWorker(create: () => Worker): Worker {
  const existing = workers.get(create)
  if (existing) return existing
  const active = create()
  workers.set(create, active)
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
    workers.delete(create)
    workerFailed = true
    for (const task of pending.values()) task.reject(error)
    pending.clear()
  }
  active.onerror = fail
  active.onmessageerror = fail
  return active
}

/**
 * Bake a texture on the main thread.
 *
 * A worker keeps the heavy generation off the render thread, but it also
 * brings its recipe set into the bundle — see `createBaker` for that split.
 */
export async function bakeTexture<Recipe extends TextureSpec>(
  recipe: TextureDefinition<Recipe>,
  options?: Parameters<Recipe['create']>[0],
): Promise<BakedTexture<ReturnType<Recipe['create']>>> {
  type Result = ReturnType<Recipe['create']>
  const result = recipe.create(options) as Result
  return { result, dispose: () => recipe.dispose(result) }
}

/**
 * A baker bound to one worker.
 *
 * The app owns the worker and names the recipes it can bake, so the worker
 * bundle carries only those textures. The worker is created once and reused
 * for every bake; if it fails, the bake falls back to the main thread.
 */
export function createBaker(
  createWorker: () => Worker,
): <Recipe extends TextureSpec>(
  recipe: TextureDefinition<Recipe>,
  options?: Parameters<Recipe['create']>[0],
) => Promise<BakedTexture<ReturnType<Recipe['create']>>> {
  // One stable factory, so the worker cache holds a single instance however
  // the caller writes the factory it passes in.
  const factory = () => createWorker()
  return async function bake<Recipe extends TextureSpec>(
    recipe: TextureDefinition<Recipe>,
    options?: Parameters<Recipe['create']>[0],
  ): Promise<BakedTexture<ReturnType<Recipe['create']>>> {
    type Result = ReturnType<Recipe['create']>
    if (
      // A photo surface is an HTML image, which the worker cannot transfer.
      recipe.type !== 'photo' &&
      !workerFailed &&
      typeof Worker !== 'undefined'
    ) {
      try {
        const active = getWorker(factory)
        const id = nextId++
        const request: TextureRequest<Parameters<Recipe['create']>[0]> = {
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
        if (!workers.size) workerFailed = true
        console.warn(`Texture worker failed for ${recipe.id}`, error)
      }
    }
    return bakeTexture(recipe, options)
  }
}
