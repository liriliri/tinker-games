import {
  Box3,
  BufferAttribute,
  Color,
  Group,
  InstancedMesh,
  Mesh,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three'
import { assets } from '../lib/models/assets'
import type { ModelDefinition, ModelInfo, ModelInstance } from './types'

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

export interface PropSpec<O = void> {
  parameters?: ModelDefinition<O>['parameters']
  /** Registry key for shared geometry. Return undefined for instance ownership. */
  geometryKey: string | ((options: O) => string | undefined)
  /** Registry key for the cached material. May depend on the options. */
  materialKey: string | ((options: O) => string)
  build: (options: O) => BufferGeometry
  surface: (options: O) => Material
  /**
   * Optional per-vertex tint for props whose colour rides on an instanced
   * attribute: the game sets that attribute per instance, so a single model
   * shown on its own needs a default painted into a copy of the geometry.
   */
  tint?: { attribute: string; colour: number }
}

function keyOf<O>(key: string | ((options: O) => string), options: O): string {
  return typeof key === 'function' ? key(options) : key
}

/**
 * Public model definition for one prop: a cached geometry and a cached
 * material, wrapped so a consumer can drop it into a scene.
 *
 * The definition is self-contained: a single model can be imported on its own
 * without pulling in the rest of its family.
 */
export function defineProp<O = void>(
  info: ModelInfo,
  spec: PropSpec<O>,
): ModelDefinition<O> {
  return defineModel({
    ...info,
    parameters: spec.parameters,
    create(options?: O) {
      const o = (options ?? {}) as O
      const key =
        typeof spec.geometryKey === 'string'
          ? spec.geometryKey
          : spec.geometryKey(o)
      let geometry =
        key === undefined
          ? spec.build(o)
          : assets.geometry(key, () => spec.build(o))
      if (spec.tint) {
        if (key !== undefined) geometry = geometry.clone()
        const c = new Color(spec.tint.colour)
        const count = geometry.attributes.position.count
        const colours = new Float32Array(count * 3)
        for (let i = 0; i < count; i++) {
          colours[i * 3] = c.r
          colours[i * 3 + 1] = c.g
          colours[i * 3 + 2] = c.b
        }
        geometry.setAttribute(
          spec.tint.attribute,
          new BufferAttribute(colours, 3),
        )
      }
      const mesh = new Mesh(
        geometry,
        assets.material(keyOf(spec.materialKey, o), () => spec.surface(o)),
      )
      mesh.castShadow = true
      mesh.receiveShadow = true
      return createInstance(mesh, {
        origin: 'ground',
        owned: () => (key === undefined || spec.tint ? [geometry] : []),
      })
    },
  })
}
