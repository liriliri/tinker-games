import { disposeAll, setTextureAnisotropy } from './surface'
import { packTextureResult } from './textureResult'
import { closeTexturePixels, textureTransfers } from './textureTransfer'
import type { TextureRequest, TextureReply } from './bakeTexture'
import type { TextureDefinition } from '../../textures/types'

/** Looks up the definition for a recipe id, inside the worker. */
export type RecipeResolver = (
  recipe: string,
) => Promise<TextureDefinition | undefined>

/**
 * Serve texture bakes from a worker.
 *
 * The app that owns the worker decides which recipes it can bake, so its
 * bundle only carries the textures it actually uses. An app that bakes a fixed
 * set at startup can skip the worker entirely and bake on the main thread.
 */
export function createTextureWorker(resolve: RecipeResolver) {
  self.onmessage = async ({ data }: MessageEvent<TextureRequest>) => {
    const { id, recipe, options, anisotropy } = data
    try {
      const definition = await resolve(recipe)
      if (!definition) throw new Error(`Unknown texture recipe: ${recipe}`)
      if (definition.type === 'photo')
        throw new Error(`Photo surfaces cannot be baked in a worker: ${recipe}`)
      setTextureAnisotropy(anisotropy)
      const result = definition.create(options)
      try {
        const packed = packTextureResult(result)
        const reply: TextureReply = { id, packed }
        try {
          self.postMessage(reply, {
            transfer: [...new Set(packed.textures.flatMap(textureTransfers))],
          })
        } catch (error) {
          packed.textures.forEach(closeTexturePixels)
          throw error
        }
      } finally {
        definition.dispose(result)
      }
    } catch (error) {
      const reply: TextureReply = { id, error: String(error) }
      self.postMessage(reply)
    } finally {
      // Transferred buffers and canvases can no longer serve a cache hit.
      disposeAll()
    }
  }
}
