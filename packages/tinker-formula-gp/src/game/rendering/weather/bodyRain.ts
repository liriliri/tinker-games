import * as THREE from 'three'
import {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
} from 'three/webgpu'
import { applyBodyRain } from 'tinker-share/shaders/weather/bodyRain.tsl'
export function copyBodyMaterial(
  source: THREE.MeshStandardMaterial | MeshStandardNodeMaterial,
) {
  const material =
    source instanceof THREE.MeshPhysicalMaterial ||
    source instanceof MeshPhysicalNodeMaterial
      ? new MeshPhysicalNodeMaterial().copy(source)
      : new MeshStandardNodeMaterial().copy(source)
  if (source instanceof MeshStandardNodeMaterial) {
    if (source.envNode) material.envNode = source.envNode
    if (source.positionNode) material.positionNode = source.positionNode
    if (source.colorNode) material.colorNode = source.colorNode
    if (source.roughnessNode) material.roughnessNode = source.roughnessNode
    if (source.emissiveNode) material.emissiveNode = source.emissiveNode
  }
  return material
}

export function createNodeBodyRain(
  source: THREE.MeshStandardMaterial | MeshStandardNodeMaterial,
  flow: THREE.Vector3,
  gloves = false,
) {
  const material = copyBodyMaterial(source)
  applyBodyRain(material, flow, gloves)
  return material
}
