import {
  getTextureJob,
  bakedTextureTransfers,
  type TextureRequest,
} from './textureJobs'
import type { TextureReply } from './prewarmTextures'
import { assets } from 'tinker-share/models/share/assets'

self.onmessage = ({ data }: MessageEvent<TextureRequest>) => {
  try {
    const result = getTextureJob(data).bake()
    const reply: TextureReply = { result }
    self.postMessage(reply, { transfer: bakedTextureTransfers(result) })
  } catch (error) {
    const reply: TextureReply = { error: String(error) }
    self.postMessage(reply)
  } finally {
    assets.dispose()
  }
}
