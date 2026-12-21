import { Texture, Vector2, Vector3 } from 'three'
import type { TextureResult } from '../types'
import {
  packTexture,
  unpackTexture,
  type TexturePixels,
} from '../../lib/three/textureTransfer'

type PackedValue =
  | { kind: 'texture'; index: number }
  | { kind: 'vector2'; value: [number, number] }
  | { kind: 'vector3'; value: [number, number, number] }
  | { kind: 'value'; value: unknown }

export interface PackedTextureResult {
  textures: TexturePixels[]
  value: PackedValue | { kind: 'record'; entries: [string, PackedValue][] }
}

export function packTextureResult(result: TextureResult): PackedTextureResult {
  const indices = new Map<Texture, number>()
  const textures: TexturePixels[] = []
  function pack(value: unknown): PackedValue {
    if (value instanceof Texture) {
      let index = indices.get(value)
      if (index === undefined) {
        index = textures.length
        textures.push(packTexture(value))
        indices.set(value, index)
      }
      return { kind: 'texture', index }
    }
    if (value instanceof Vector2)
      return { kind: 'vector2', value: value.toArray() }
    if (value instanceof Vector3)
      return { kind: 'vector3', value: value.toArray() }
    return { kind: 'value', value }
  }

  const value =
    result instanceof Texture
      ? pack(result)
      : {
          kind: 'record' as const,
          entries: Object.entries(result).map(
            ([key, value]): [string, PackedValue] => [key, pack(value)],
          ),
        }
  return { textures, value }
}

export function unpackTextureResult({ textures, value }: PackedTextureResult) {
  const maps: Texture[] = []
  try {
    for (const pixels of textures) maps.push(unpackTexture(pixels))
  } catch (error) {
    maps.forEach((texture) => texture.dispose())
    throw error
  }
  function unpack(entry: PackedValue): unknown {
    switch (entry.kind) {
      case 'texture':
        return maps[entry.index]
      case 'vector2':
        return new Vector2(...entry.value)
      case 'vector3':
        return new Vector3(...entry.value)
      case 'value':
        return entry.value
    }
  }
  const result =
    value.kind === 'record'
      ? Object.fromEntries(
          value.entries.map(([key, entry]) => [key, unpack(entry)]),
        )
      : unpack(value)
  return {
    result: result as TextureResult,
    dispose: () => maps.forEach((texture) => texture.dispose()),
  }
}
