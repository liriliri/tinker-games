import { sky } from 'tinker-share/shaders/environment/sky'
import * as THREE from 'three'

/**
 * Inverted sky dome — mainly so puddle reflections have a real sky to mirror
 * instead of a flat clear-color. Soft sun glow matches the warm key light.
 */
export function createSkyDome(sunDirection: THREE.Vector3) {
  const material = new THREE.ShaderMaterial({
    name: 'BattleSky',
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x4e74a8) },
      uHorizon: { value: new THREE.Color(0xc8d6e6) },
      uGround: { value: new THREE.Color(0x8a93a0) },
      uSunDir: { value: sunDirection.clone().normalize() },
      uSunColor: { value: new THREE.Color(0xffe8c8) },
    },
    vertexShader: sky.vertexShader,
    fragmentShader: sky.fragmentShader,
  })

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -1000
  mesh.name = 'sky'
  return mesh
}
