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

export type ModelParameter = { label: string } & (
  | { initial: number; min: number; max: number; step: number }
  | { initial: string; choices: Record<string, string | number> }
)

export type ModelParameters = Record<string, ModelParameter>

/** The option bag a consumer hands to `create`, as the viewer builds it. */
export type ModelOptions = Record<string, string | number>

export interface ModelDefinition<
  Options = void,
  PreviewOptions = Options,
> extends ModelInfo {
  ready?: Promise<void>
  parameters?: ModelParameters
  create(options?: Options): ModelInstance
  createPreview?(options?: PreviewOptions): ModelInstance
}
