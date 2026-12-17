import type { Object3D } from 'three'

export interface ModelAnimation {
  time: number
  playing: boolean
  speed: number
}

export interface ModelInstance {
  root: Object3D
  anchors: Record<string, Object3D>
  animations: Record<string, ModelAnimation>
  update?(dt: number): void
  dispose(): void
}

export interface ModelInfo {
  id: string
  name: string
  category: string
  group: string
  tags?: readonly string[]
  preview?: { yaw?: number; elevation?: number }
}

export interface ModelDefinition<Options = void> extends ModelInfo {
  ready?: Promise<void>
  create(options?: Options): ModelInstance
}
