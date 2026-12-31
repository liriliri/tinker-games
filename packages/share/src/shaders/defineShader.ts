import type { ShaderDefinition, ShaderPreviewRenderer } from './types'

export type * from './types'

export const tslRenderers = [
  'webgpu',
  'webgl',
] as const satisfies readonly ShaderPreviewRenderer[]

export const glslAndTsl = [...tslRenderers, 'glsl'] as const

export function defineShader<T extends ShaderDefinition>(definition: T): T {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(definition.id))
    throw new Error(`Invalid shader id: ${definition.id}`)
  return definition
}
