import type { DataTexture, Texture } from 'three'
import type { MaterialMaps } from '../lib/textures/surface'
import type { SurfaceMaps } from '../lib/textures/texture'

export interface TextureOptions {
  size?: number
}

/** Options for a photo-backed surface. */
export interface PhotoSurfaceOptions {
  /** Repeat on both axes. */
  repeat?: number
  /** Anisotropy request — the driver clamps it to what the GPU supports. */
  anisotropy?: number
  /** Rotation in radians around the UV pivot. */
  rotation?: number
  /** UV pivot for the rotation, 0..1. */
  center?: number
  /** Called once both maps have loaded. */
  onLoad?: () => void
}

/**
 * A photo-backed surface: an albedo map and the normal map that goes with it.
 *
 * The worker path carries byte buffers, so a surface backed by an HTML image
 * cannot travel across the thread boundary.
 */
export interface PhotoSurface {
  /** Albedo, sRGB. */
  map: Texture
  /** Tangent-space normal map, linear. */
  normalMap: Texture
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
  type: 'surface' | 'decal' | 'mask' | 'sprite' | 'photo'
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
    | { type: 'photo'; create(options?: PhotoSurfaceOptions): PhotoSurface }
  )

export type TextureResult = ReturnType<TextureSpec['create']>
export type TextureDefinition<T extends TextureSpec = TextureSpec> = T & {
  dispose(result: ReturnType<T['create']>): void
}
