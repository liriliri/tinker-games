import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
import {
  InstancedInterleavedBuffer,
  type InstancedMesh,
  type MeshLambertMaterialParameters,
} from 'three'
import { MeshLambertNodeMaterial, type Node } from 'three/webgpu'
import {
  Fn,
  OnObjectUpdate,
  float,
  instancedDynamicBufferAttribute,
  mat4,
  output,
  modelWorldMatrix,
  positionGeometry,
  positionLocal,
  reference,
  transformNormalToView,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type * as THREE from 'three'

export interface CanopyUniforms {
  uTime: THREE.IUniform<number>
  uLightDirection: THREE.IUniform<THREE.Vector3>
  uLitColor: THREE.IUniform<THREE.Color>
  uShadowColor: THREE.IUniform<THREE.Color>
  uHighlightColor: THREE.IUniform<THREE.Color>
  uLeafSparse: THREE.IUniform<number>
}

export function createCanopyMaterial(
  parameters: MeshLambertMaterialParameters,
  uniforms: CanopyUniforms,
  centerY: number,
) {
  const material = new MeshLambertNodeMaterial(parameters)
  const time = reference('value', 'float', uniforms.uTime)
  const light = reference('value', 'vec3', uniforms.uLightDirection)
  const shadow = reference('value', 'color', uniforms.uShadowColor).rgb
  const lit = reference('value', 'color', uniforms.uLitColor).rgb
  const highlight = reference('value', 'color', uniforms.uHighlightColor).rgb
  const sparse = reference('value', 'float', uniforms.uLeafSparse)

  const matrices = new WeakMap<
    InstancedMesh['instanceMatrix'],
    { matrix: Node<'mat4'>; sync: () => void }
  >()
  const instanceMatrix = (object: InstancedMesh) => {
    const source = object.instanceMatrix
    const existing = matrices.get(source)
    if (existing) {
      OnObjectUpdate(existing.sync)
      return existing.matrix
    }

    // Full arenas can exceed the uniform-buffer limit for instance matrices.
    const data = new InstancedInterleavedBuffer(source.array, 16)
    data.setUsage(source.usage)
    const sync = () => {
      if (data.version === source.version) return
      data.version = source.version
      data.clearUpdateRanges()
      data.updateRanges.push(...source.updateRanges)
    }
    OnObjectUpdate(sync)
    const matrix = mat4(
      instancedDynamicBufferAttribute(data, 'vec4' as const, 16, 0),
      instancedDynamicBufferAttribute(data, 'vec4' as const, 16, 4),
      instancedDynamicBufferAttribute(data, 'vec4' as const, 16, 8),
      instancedDynamicBufferAttribute(data, 'vec4' as const, 16, 12),
    )
    matrices.set(source, { matrix, sync })
    return matrix
  }
  const center = varying(
    Fn((builder): Node<'vec3'> => {
      const object = builder.object as InstancedMesh
      const local = vec4(0, centerY, 0, 1)
      const transformed = object.isInstancedMesh
        ? instanceMatrix(object).mul(local)
        : local
      return modelWorldMatrix.mul(transformed).xyz
    })(),
  )
  material.positionNode = Fn((builder) => {
    const object = builder.object as InstancedMesh
    const instance = object.isInstancedMesh ? instanceMatrix(object) : null
    const origin = instance?.mul(vec4(0, 0, 0, 1))
    const phase = origin ? origin.x.mul(1.7).add(origin.z.mul(1.1)) : float(0)
    const t = time.mul(0.75).add(phase)
    const p = positionGeometry
    const amplitude = p.y.max(0).mul(1.8).add(0.2).mul(0.048)
    const gust = p.x
      .mul(7.5)
      .add(t)
      .sin()
      .mul(0.55)
      .add(
        p.z
          .mul(7.5 * 0.7)
          .add(t.mul(1.3))
          .sin()
          .mul(0.45),
      )
    const offset = vec3(
      gust,
      t.mul(1.8).add(phase).sin().mul(0.12),
      p.y.mul(7.5).add(t.mul(0.9)).cos().mul(0.85),
    ).mul(amplitude)
    return positionLocal.add(
      instance ? instance.mul(vec4(offset, 0)).xyz : offset,
    )
  })()
  const world = varying(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz)
  const hash = world.xz
    .mul(11.3)
    .dot(vec2(127.1, 311.7))
    .sin()
    .mul(43758.5453)
    .fract()
  material.maskNode = sparse
    .lessThanEqual(0.01)
    .or(hash.greaterThanEqual(sparse))
  const alignment = world.sub(center).normalize().dot(light)
  const base = alignment.smoothstep(-1, 2.7).mix(shadow, lit)
  const shadowFactor = float(1).toVar()
  material.colorNode = Fn(() => {
    shadowFactor.assign(1)
    return alignment.smoothstep(0.5, 1.8).mix(base, highlight)
  })()
  material.receivedShadowNode = Fn(([received]: [Node<'vec4'>]) => {
    shadowFactor.mulAssign(received.r)
    return received
  }) as unknown as typeof material.receivedShadowNode
  material.outputNode = vec4(output.rgb.mul(shadowFactor.mix(0.2, 1)), output.a)
  material.normalNode = transformNormalToView(vec3(0, 1, 0))
  return material
}

export const canopy = defineShader({
  ...shaders.canopy,
  previewRenderers: tslRenderers,
  createMaterial: createCanopyMaterial,
})
