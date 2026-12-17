import { Box3, Group, InstancedMesh, Mesh, Vector3, type Object3D } from 'three'
import type { ModelDefinition, ModelInstance } from './types'

export type * from './types'

export function defineModel<T extends ModelDefinition<never>>(definition: T) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(definition.id))
    throw new Error(`Invalid model id: ${definition.id}`)
  return definition
}

interface Disposable {
  dispose(): void
}

interface InstanceOptions {
  origin: 'ground' | 'center' | 'native'
  length?: number
  anchors?: ModelInstance['anchors']
  animation?: {
    name: string
    sample(time: number, dt: number): void
  }
  // Return only resources owned by this instance, excluding shared templates.
  owned(mesh: Mesh): (Disposable | Disposable[])[]
}

export function createInstance(
  content: Object3D,
  options: InstanceOptions,
): ModelInstance {
  const root = new Group()
  const { animation, anchors = {} } = options
  const state = { time: 0, playing: true, speed: 1 }
  animation?.sample(0, 0)
  if (options.origin !== 'native') {
    const bounds = new Box3().setFromObject(content)
    const center = bounds.getCenter(new Vector3())
    if (options.origin === 'ground') center.y = bounds.min.y
    const scale =
      options.length === undefined
        ? 1
        : options.length / (bounds.max.z - bounds.min.z)
    if (!Number.isFinite(scale) || scale <= 0)
      throw new RangeError('Invalid model length')
    content.scale.multiplyScalar(scale)
    content.position.sub(center.multiplyScalar(scale))
  }
  root.add(content)

  const resources = new Set<Disposable>()
  content.traverse((node) => {
    if (!(node instanceof Mesh)) return
    if (node instanceof InstancedMesh) resources.add(node)
    for (const resource of options.owned(node).flat()) resources.add(resource)
  })
  return {
    root,
    anchors,
    animations: animation ? { [animation.name]: state } : {},
    update: animation
      ? (dt) => {
          if (!state.playing) return
          const step = dt * state.speed
          state.time += step
          animation.sample(state.time, step)
        }
      : undefined,
    dispose() {
      root.removeFromParent()
      for (const resource of resources) resource.dispose()
      resources.clear()
    },
  }
}
