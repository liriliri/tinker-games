import type { ShaderDefinition } from './types'

export type * from './types'

export function defineShader<T extends ShaderDefinition>(definition: T): T {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(definition.id))
    throw new Error(`Invalid shader id: ${definition.id}`)
  return definition
}
