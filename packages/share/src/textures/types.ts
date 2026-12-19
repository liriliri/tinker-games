import type { DataTexture, Texture } from 'three'
import type { MaterialMaps } from './share/surface'
import type { SurfaceMaps } from './share/texture'

export interface TextureOptions {
  size?: number
}

export interface CachedSurfaceOptions extends TextureOptions {
  key?: string
}

export interface MaskData {
  texture: DataTexture
  data: Uint8Array
  size: number
}

export interface TextureInfo {
  id: string
  name: string
  category: string
  type: 'surface' | 'decal' | 'mask' | 'sprite'
  ownership: 'shared' | 'owned'
  tags?: readonly string[]
  preview?: { size?: number; tiles?: number; normalScale?: number }
}

export type TextureSpec = TextureInfo &
  (
    | {
        type: 'surface'
        create(options?: TextureOptions): MaterialMaps | SurfaceMaps
      }
    | { type: 'decal'; create(options?: TextureOptions): SurfaceMaps }
    | { type: 'mask'; create(options?: TextureOptions): Texture | MaskData }
    | { type: 'sprite'; create(options?: TextureOptions): Texture }
  )

export type TextureResult = ReturnType<TextureSpec['create']>
export type TextureDefinition<T extends TextureSpec = TextureSpec> = T & {
  dispose(result: ReturnType<T['create']>): void
}
