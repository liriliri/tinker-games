import * as THREE from 'three'

export function pitKitMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.05,
    envMapIntensity: 0.65,
  })
}
