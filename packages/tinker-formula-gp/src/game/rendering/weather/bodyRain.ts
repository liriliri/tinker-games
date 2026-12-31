import type * as THREE from 'three'
import { bodyRain } from 'tinker-share/shaders/weather/bodyRain'

export function addBodyRain(
  material: THREE.Material,
  flow: THREE.Vector3,
  gloves = false,
) {
  bodyRain.apply(material, flow, gloves)
}
