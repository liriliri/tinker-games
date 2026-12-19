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
  const c =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement('canvas'), { width: w, height: h })
  c.width = w
  c.height = h
  return c
}

export function canvas2d(w: number, h: number): { c: Canvas2D; x: Ctx2D } {
  const c = makeCanvas(w, h)
  const x =
    typeof OffscreenCanvas !== 'undefined' && c instanceof OffscreenCanvas
      ? c.getContext('2d', { willReadFrequently: false })
      : (c as HTMLCanvasElement).getContext('2d', { willReadFrequently: false })
  if (!x) throw new Error('2D canvas context unavailable')
  return { c, x }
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
