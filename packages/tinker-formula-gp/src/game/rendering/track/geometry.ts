import * as THREE from 'three'

/**
 * The track's own geometry helpers.
 *
 * Every surface the circuit is made of — road, kerbs, painted lines, run-off,
 * verge, service road and the pit lane — is a triangle strip built from a
 * position list, a uv list and one index list, so they all share these two
 * builders.
 */

/** A vertex-coloured strip: position, uv and colour over one index list. */
export function ribbonGeometry(
  pos: number[] | Float32Array,
  uv: number[] | Float32Array,
  col: number[] | Float32Array | null,
  idx: number[],
  options: { boundingSphere?: boolean } = {},
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  if (options.boundingSphere) g.computeBoundingSphere()
  return g
}

/** A plain strip: position and uv over one index list. */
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
