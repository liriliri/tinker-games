import { Color, SRGBColorSpace, type Texture } from 'three'
import { canvas2d } from '../../../../../lib/textures/canvas'

const baseColours = new WeakMap<Texture, Color>()

export function setLiveryBaseColour(
  texture: Texture,
  rgb: [number, number, number],
): void {
  baseColours.set(texture, new Color().fromArray(rgb))
}

/** Sample once per livery texture when no precomputed paint color is available. */
export function liveryBaseColour(texture?: Texture | null): Color {
  if (!texture) return new Color(0x2a2c33)
  const cached = baseColours.get(texture)
  if (cached) return cached.clone()
  const colour = sampleTextureColour(texture)
  baseColours.set(texture, colour)
  return colour.clone()
}

function sampleTextureColour(texture: Texture): Color {
  const fallback = () => new Color(0x2a2c33)
  const img = texture.image as CanvasImageSource | undefined
  if (!img) return fallback()
  try {
    const N = 256,
      M = 128
    const { x } = canvas2d(N, M, true)
    x.imageSmoothingEnabled = false
    x.drawImage(img, 0, 0, N, M)
    const d = x.getImageData(0, 0, N, M).data
    const bins = new Map<number, number[]>()
    let best: number[] | null = null
    for (let i = 0; i < d.length; i += 4) {
      const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4)
      let b = bins.get(key)
      if (!b) bins.set(key, (b = [0, 0, 0, 0]))
      b[0] += d[i]
      b[1] += d[i + 1]
      b[2] += d[i + 2]
      b[3]++
      if (!best || b[3] > best[3]) best = b
    }
    if (!best) return fallback()
    return new Color().setRGB(
      best[0] / best[3] / 255,
      best[1] / best[3] / 255,
      best[2] / best[3] / 255,
      SRGBColorSpace,
    )
  } catch {
    return fallback()
  }
}
