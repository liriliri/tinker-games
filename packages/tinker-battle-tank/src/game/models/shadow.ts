import * as THREE from 'three'

/**
 * Flags every mesh under `group` to cast shadows, and optionally to receive
 * them. Replaces the per-model `traverse` + `isMesh` boilerplate.
 */
export function enableShadows(group: THREE.Object3D, receive = false) {
  group.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return
    child.castShadow = true
    child.receiveShadow = receive
  })
}
