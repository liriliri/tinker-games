import type * as THREE from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { attribute, mix, varying, vec3 } from 'three/tsl'

/** Tint vertex colours from an instanced RGB attribute on masked vertices. */
export function applyInstanceMaskTint(
  material: THREE.MeshStandardMaterial,
  attributeName: string,
  _cacheKey: string,
): THREE.Material {
  const node = new MeshStandardNodeMaterial().copy(material)
  node.vertexColors = false
  const mask = attribute<'float'>('aMask', 'float')
  const tint = attribute<'vec3'>(attributeName, 'vec3')
  node.colorNode = varying(
    attribute<'vec3'>('color', 'vec3').mul(mix(vec3(1.0), tint, mask)),
  )
  material.dispose()
  return node
}
