import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js'

export interface ShaderInfo {
  id: string
  name: string
  category: string
  type: 'shader' | 'patch' | 'pass'
  tags?: readonly string[]
}

export type ShaderDefinition = ShaderInfo &
  (
    | { type: 'shader'; vertexShader: string; fragmentShader: string }
    // Each patch has its own material and uniform types, inferred by defineShader.
    | { type: 'patch'; apply: (material: never, ...args: never[]) => void }
    | { type: 'pass'; create: () => Pass }
  )
