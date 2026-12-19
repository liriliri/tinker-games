import {
  BufferAttribute,
  Color,
  Mesh,
  type BufferGeometry,
  type Material,
} from 'three'
import { createInstance, defineModel } from '../defineModel'
import type { ModelDefinition, ModelInfo } from '../types'
import { assets } from './assets'

export interface PropSpec<O = void> {
  /** Registry key for the cached geometry. May depend on the options. */
  geometryKey: string | ((options: O) => string)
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
export function propDefinition<O = void>(
  info: ModelInfo,
  spec: PropSpec<O>,
): ModelDefinition<O> {
  return defineModel({
    ...info,
    create(options?: O) {
      const o = (options ?? {}) as O
      let geometry = assets.geometry(keyOf(spec.geometryKey, o), () =>
        spec.build(o),
      )
      if (spec.tint) {
        geometry = geometry.clone()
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
      // Geometry and material live in the shared registry, so an instance
      // owns nothing: the registry disposes them with the rest of the scene.
      return createInstance(mesh, { origin: 'ground', owned: () => [] })
    },
  })
}
