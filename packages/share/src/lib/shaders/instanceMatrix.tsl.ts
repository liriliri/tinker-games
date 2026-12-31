import { InstancedInterleavedBuffer, InstancedMesh } from 'three'
import { type Node, type StorageInstancedBufferAttribute } from 'three/webgpu'
import { instanceIndex, instancedBufferAttribute, storage } from 'three/tsl'
import type { InstancedBufferAttribute, Object3D } from 'three'

type InstanceMatrixAttribute =
  InstancedBufferAttribute | StorageInstancedBufferAttribute

export function instanceMatrixNode(
  object: Object3D,
  fallback?: InstanceMatrixAttribute,
): Node<'mat4'> | null {
  const attribute =
    object instanceof InstancedMesh ? object.instanceMatrix : fallback
  if (!attribute) return null
  if (
    'isStorageInstancedBufferAttribute' in attribute &&
    attribute.isStorageInstancedBufferAttribute
  ) {
    return storage(attribute, 'mat4', Math.max(attribute.count, 1)).element(
      instanceIndex,
    ) as unknown as Node<'mat4'>
  }
  // The WebGPU backend uses the interleaved buffer's divisor, not the
  // attribute's instanced flag. A raw array would advance per vertex.
  const buffer = new InstancedInterleavedBuffer(
    attribute.array as Float32Array,
    16,
  )
  return instancedBufferAttribute(buffer, 'mat4') as Node<'mat4'>
}
