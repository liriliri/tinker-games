import * as THREE from 'three'

/**
 * Flags every mesh under `root` to cast shadows, and optionally to receive
 * them. Replaces the per-model `traverse` + `isMesh` boilerplate.
 */
export function setShadows<T extends THREE.Object3D>(
  root: T,
  cast = true,
  receive = true,
): T {
  root.traverse((child) => {
    const mesh = child as THREE.Object3D & {
      isMesh?: boolean
      isInstancedMesh?: boolean
    }
    if (!mesh.isMesh && !mesh.isInstancedMesh) return
    mesh.castShadow = cast
    mesh.receiveShadow = receive
  })
  return root
}
