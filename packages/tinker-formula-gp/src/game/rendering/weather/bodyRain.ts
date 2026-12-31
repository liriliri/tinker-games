import * as THREE from 'three'
import {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
} from 'three/webgpu'
import { applyBodyRain } from 'tinker-share/shaders/weather/bodyRain.tsl'
export function createNodeBodyRain(
  source: THREE.MeshStandardMaterial,
  flow: THREE.Vector3,
  gloves = false,
) {
  const material =
    source instanceof THREE.MeshPhysicalMaterial
      ? new MeshPhysicalNodeMaterial().copy(source)
      : new MeshStandardNodeMaterial().copy(source)
  applyBodyRain(material, flow, gloves)
  return material
}
