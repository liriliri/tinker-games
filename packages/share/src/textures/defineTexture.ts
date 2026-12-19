import type { Texture } from 'three'
import type { TextureDefinition, TextureSpec } from './types'

export type * from './types'

export function defineTexture<T extends TextureSpec>(
  definition: T,
): TextureDefinition<T> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(definition.id))
    throw new Error(`Invalid texture id: ${definition.id}`)
  return {
    ...definition,
    dispose(result: ReturnType<T['create']>) {
      // Shared maps stay valid until the cache owner calls disposeAll().
      if (definition.ownership === 'shared') return
      const values: unknown[] =
        'isTexture' in result ? [result] : Object.values(result)
      for (const value of new Set(values)) {
        if (isTexture(value)) value.dispose()
      }
    },
  }
}

function isTexture(value: unknown): value is Texture {
  return (
    typeof value === 'object' &&
    value !== null &&
    'isTexture' in value &&
    value.isTexture === true
  )
}
