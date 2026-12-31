import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js'
import type { Node, NodeMaterial } from 'three/webgpu'

export interface ShaderInfo {
  id: string
  name: string
  category: string
  type: 'shader' | 'patch' | 'pass'
  tags?: readonly string[]
}

export type ShaderPreviewRenderer = 'webgpu' | 'webgl' | 'glsl'

export type ShaderDefinition = ShaderInfo & {
  previewRenderers?: readonly ShaderPreviewRenderer[]
} & (
    | { type: 'shader'; vertexShader: string; fragmentShader: string }
    // A TSL program: a node material for WebGPURenderer, built from the caller's uniforms.
    | { type: 'shader'; createMaterial: (...args: never[]) => NodeMaterial }
    // Each patch has its own material and uniform types, inferred by defineShader.
    | { type: 'patch'; apply: (material: never, ...args: never[]) => void }
    | { type: 'pass'; create: () => Pass }
    | { type: 'pass'; createNode: (input: Node<'vec4'>) => Node<'vec4'> }
  )
