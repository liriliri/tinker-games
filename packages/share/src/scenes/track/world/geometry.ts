import * as THREE from 'three'

/** Use a different index buffer without duplicating the vertex attributes. */
export function geometryWithIndex(
  source: THREE.BufferGeometry,
  index: THREE.BufferAttribute | number[],
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  for (const [name, attribute] of Object.entries(source.attributes)) {
    geometry.setAttribute(name, attribute)
  }
  geometry.setIndex(index)
  return geometry
}

export {
  appendGridIndices,
  stripGeometry,
  ribbonGeometry,
} from '../../../lib/models/ribbon'

/**
 * Static, world-space ribbons are indexed in road order. Give the raycaster
 * short sections with tight bounds while sharing the render mesh's buffers.
 * These query meshes never enter the scene.
 */
export function surfaceSections(mesh: THREE.Mesh): THREE.Mesh[] {
  const position = mesh.geometry.getAttribute('position')
  const index = mesh.geometry.getIndex()!
  const sections: THREE.Mesh[] = []
  const point = new THREE.Vector3()
  const stride = 128 * 3
  for (let start = 0; start < index.count; start += stride) {
    const end = Math.min(start + stride, index.count)
    const bounds = new THREE.Box3()
    for (let i = start; i < end; i++) {
      bounds.expandByPoint(point.fromBufferAttribute(position, index.getX(i)))
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', position)
    geometry.setIndex(index)
    geometry.setDrawRange(start, end - start)
    geometry.boundingBox = bounds
    geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere())
    sections.push(new THREE.Mesh(geometry, mesh.material))
  }
  return sections
}
