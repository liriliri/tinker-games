import { textures } from './catalog'
import { disposeAll, setTextureAnisotropy } from './share/surface'
import { packTextureResult } from './share/textureResult'
import {
  closeTexturePixels,
  textureTransfers,
} from '../lib/three/textureTransfer'
import type { TextureRequest, TextureReply } from '../lib/three/bakeTexture'

self.onmessage = async ({ data }: MessageEvent<TextureRequest>) => {
  const { id, recipe, options, anisotropy } = data
  try {
    const entry = textures.find((texture) => texture.id === recipe)
    if (!entry) throw new Error(`Unknown texture recipe: ${recipe}`)
    const definition = await entry.load()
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
