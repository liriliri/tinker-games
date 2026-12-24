import { writeHeightNormals } from './texture'
import * as THREE from 'three'
import { cached, textureAnisotropy } from './surface'

export type Canvas2D = HTMLCanvasElement | OffscreenCanvas
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

interface CanvasTextureOptions {
  srgb?: boolean
  repeat?: boolean
  mips?: boolean
  flipY?: boolean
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
  {
    srgb = true,
    repeat = false,
    mips = true,
    flipY,
  }: CanvasTextureOptions = {},
): THREE.CanvasTexture<Canvas2D> {
  const t = new THREE.CanvasTexture<Canvas2D>(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  t.generateMipmaps = mips
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = textureAnisotropy
  if (flipY !== undefined) t.flipY = flipY
  t.needsUpdate = true
  return t
}

export interface PaintOptions {
  anisotropy?: number
  srgb?: boolean
  wrapS?: THREE.Wrapping
  wrapT?: THREE.Wrapping
}

/**
 * Draw a canvas texture through a callback and memoise it by key, so a scene
 * never bakes the same sheet twice.
 */
export function drawCanvasTexture(
  key: string,
  w: number,
  h: number,
  draw: (ctx: Ctx2D, w: number, h: number) => void,
  o: PaintOptions = {},
): THREE.CanvasTexture<Canvas2D> {
  return cached(`canvas:${key}`, () => paintCanvasTexture(w, h, draw, o))
}

export function paintCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: Ctx2D, w: number, h: number) => void,
  o: PaintOptions = {},
): THREE.CanvasTexture<Canvas2D> {
  const cv =
    typeof document === 'undefined'
      ? makeCanvas(w, h)
      : Object.assign(document.createElement('canvas'), { width: w, height: h })
  draw(ctx2d(cv), w, h)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace
  t.wrapS = o.wrapS ?? THREE.RepeatWrapping
  t.wrapT = o.wrapT ?? THREE.ClampToEdgeWrapping
  t.anisotropy = o.anisotropy ?? textureAnisotropy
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
