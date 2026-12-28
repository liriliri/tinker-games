import * as THREE from 'three'
import { canvas2d, type Canvas2D } from './canvas'

interface DataImage {
  data: Uint8Array
  width: number
  height: number
  depth?: number
}

type TextureImage = DataImage | ImageBitmap

export interface TexturePixels {
  image: TextureImage
  mipmaps: TextureImage[]
  settings: Pick<
    THREE.Texture,
    | 'wrapS'
    | 'wrapT'
    | 'magFilter'
    | 'minFilter'
    | 'format'
    | 'type'
    | 'colorSpace'
    | 'channel'
    | 'anisotropy'
    | 'generateMipmaps'
    | 'flipY'
    | 'premultiplyAlpha'
    | 'unpackAlignment'
  >
  repeat: [number, number]
}

export function packTexture(texture: THREE.Texture): TexturePixels {
  const {
    wrapS,
    wrapT,
    magFilter,
    minFilter,
    format,
    type,
    colorSpace,
    channel,
    anisotropy,
    generateMipmaps,
    flipY,
    premultiplyAlpha,
    unpackAlignment,
  } = texture
  const pack = (image: unknown): TextureImage => {
    if (
      typeof OffscreenCanvas !== 'undefined' &&
      image instanceof OffscreenCanvas
    )
      return image.transferToImageBitmap()
    if (
      image &&
      typeof image === 'object' &&
      'data' in image &&
      image.data instanceof Uint8Array
    )
      return image as DataImage
    throw new Error('Unsupported worker texture image')
  }
  const mipmaps = texture.mipmaps ?? []
  const image = pack(texture.image)
  return {
    image,
    mipmaps: mipmaps.map((mip) => (mip === texture.image ? image : pack(mip))),
    settings: {
      wrapS,
      wrapT,
      magFilter,
      minFilter,
      format,
      type,
      colorSpace,
      channel,
      anisotropy,
      generateMipmaps,
      flipY,
      premultiplyAlpha,
      unpackAlignment,
    },
    repeat: texture.repeat.toArray(),
  }
}

export function textureTransfers(pixels: TexturePixels): Transferable[] {
  return [
    ...new Set(
      [pixels.image, ...pixels.mipmaps].map((image) =>
        'data' in image ? image.data.buffer : image,
      ),
    ),
  ]
}

export function closeTexturePixels(pixels: TexturePixels): void {
  for (const image of new Set([pixels.image, ...pixels.mipmaps])) {
    if (!('data' in image)) image.close()
  }
}

export function unpackTexture(pixels: TexturePixels): THREE.Texture {
  const restore = (image: TextureImage): Canvas2D | DataImage => {
    if ('data' in image) return image
    const { c, x } = canvas2d(image.width, image.height)
    x.drawImage(image, 0, 0)
    return c
  }
  const image = restore(pixels.image)
  const texture =
    'data' in image
      ? image.depth === undefined
        ? new THREE.DataTexture(image.data, image.width, image.height)
        : new THREE.Data3DTexture(
            image.data,
            image.width,
            image.height,
            image.depth,
          )
      : new THREE.CanvasTexture(image)
  const mipmaps = pixels.mipmaps.map((mip) =>
    mip === pixels.image ? image : restore(mip),
  )
  Object.assign(texture, pixels.settings, { mipmaps })
  texture.repeat.fromArray(pixels.repeat)
  texture.needsUpdate = true
  return texture
}
