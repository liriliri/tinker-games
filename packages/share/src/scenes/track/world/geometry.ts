import * as THREE from 'three'

/**
 * Shared triangle-strip builders for every track surface: road, kerbs, painted
 * lines, run-off, verge, service road and pit lane.
 */

/** A vertex-coloured strip: position, uv and colour over one index list. */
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

export function ribbonGeometry(
  pos: number[] | Float32Array,
  uv: number[] | Float32Array,
  col: number[] | Float32Array | null,
  idx: number[],
  options: { boundingSphere?: boolean } = {},
): THREE.BufferGeometry {
  const g = stripGeometry(pos, uv, idx, options)
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}

export function stripGeometry(
  pos: number[] | Float32Array,
  uv: number[] | Float32Array | null,
  idx: number[],
  options: { boundingSphere?: boolean } = {},
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  if (options.boundingSphere) g.computeBoundingSphere()
  return g
}

/**
 * Append triangles for a row-major `rows × cols` grid; quads wind
 * `(a, b, d) (b, e, d)`, and `flip` reverses them for mirrored strips.
 */
export function appendGridIndices(
  idx: number[],
  rows: number,
  cols: number,
  base = 0,
  flip = false,
): void {
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = base + r * cols + c
      const b = a + 1
      const d = a + cols
      const e = d + 1
      if (flip) idx.push(a, d, b, b, d, e)
      else idx.push(a, b, d, b, e, d)
    }
  }
}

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
