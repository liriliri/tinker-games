import * as THREE from 'three'

/**
 * Type guards for the Three.js object tree. `THREE.Object3D` does not declare
 * the `is*` flags its subclasses set, so they are narrowed here.
 */

export function isMesh(o: THREE.Object3D): o is THREE.Mesh {
  return (o as THREE.Mesh).isMesh === true
}

export function isInstancedMesh(o: THREE.Object3D): o is THREE.InstancedMesh {
  return (o as THREE.InstancedMesh).isInstancedMesh === true
}

export function isPoints(o: THREE.Object3D): o is THREE.Points {
  return (o as THREE.Points).isPoints === true
}
