import { writeHeightNormals } from './texture'
import * as THREE from 'three'
import { textureAnisotropy } from './surface'

export type Canvas2D = HTMLCanvasElement | OffscreenCanvas
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

interface CanvasTextureOptions {
  srgb?: boolean
  repeat?: boolean
  mips?: boolean
}

export function makeCanvas(w: number, h: number): Canvas2D {
  return typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), { width: w, height: h })
}

export function ctx2d(c: Canvas2D, willReadFrequently = false): Ctx2D {
  const x =
    typeof OffscreenCanvas !== 'undefined' && c instanceof OffscreenCanvas
      ? c.getContext('2d', { willReadFrequently })
      : (c as HTMLCanvasElement).getContext('2d', { willReadFrequently })
  if (!x) throw new Error('2D canvas context unavailable')
  return x
}

export function canvas2d(
  w: number,
  h: number,
  willReadFrequently = false,
): { c: Canvas2D; x: Ctx2D } {
  const c = makeCanvas(w, h)
  return { c, x: ctx2d(c, willReadFrequently) }
}

export function canvasTexture(
  c: Canvas2D,
  { srgb = true, repeat = false, mips = true }: CanvasTextureOptions = {},
): THREE.CanvasTexture<Canvas2D> {
  const t = new THREE.CanvasTexture<Canvas2D>(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  t.generateMipmaps = mips
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = textureAnisotropy
  t.needsUpdate = true
  return t
}

// Read the red channel as a seamless height field.
export function canvasNormalMap(hc: Canvas2D, strength: number): Canvas2D {
  const w = hc.width,
    h = hc.height
  const src = ctx2d(hc, true).getImageData(0, 0, w, h).data
  const { c, x } = canvas2d(w, h)
  const out = x.createImageData(w, h)
  writeHeightNormals(
    out.data,
    w,
    h,
    (px, py) => src[(py * w + px) * 4],
    strength / 255,
    true,
  )
  x.putImageData(out, 0, 0)
  return c
}
