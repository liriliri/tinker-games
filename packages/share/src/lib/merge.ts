import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Bakes every mesh under `group` into one mesh per material.
 *
 * The tank kits are built from ~100 small boxes and cylinders each, and every
 * one of them is a separate draw call — in the beauty pass and again in the
 * shadow pass. Six tanks on the field therefore cost well over a thousand
 * draw calls per frame, which is what saturates the GPU. The parts never move
 * relative to each other, so they can be flattened into one buffer per
 * material without changing how the model looks.
 *
 * Meshes flagged with `userData.noMerge` are left alone (the bullet exhaust
 * flame scales on its own, so it must stay a separate node).
 */
export function mergeGroupByMaterial(
  group: THREE.Object3D,
  /** `shared` marks the result as outliving every instance of the group. */
  options: { shared?: boolean } = {},
) {
  group.updateMatrixWorld(true)
  const rootInverse = new THREE.Matrix4().copy(group.matrixWorld).invert()

  interface Bucket {
    sources: THREE.Mesh[]
    geometries: THREE.BufferGeometry[]
    castShadow: boolean
    receiveShadow: boolean
  }
  const buckets = new Map<THREE.Material, Bucket>()
  const originals = new Set<THREE.BufferGeometry>()

  group.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh) return
    if (mesh.userData.noMerge) return
    // Multi-material meshes use geometry groups — leave them alone.
    if (Array.isArray(mesh.material)) return

    const geometry = bakeGeometry(mesh.geometry)
    geometry.applyMatrix4(
      new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld),
    )

    const bucket = buckets.get(mesh.material)
    if (bucket) {
      bucket.sources.push(mesh)
      bucket.geometries.push(geometry)
      bucket.castShadow ||= mesh.castShadow
      bucket.receiveShadow ||= mesh.receiveShadow
    } else {
      buckets.set(mesh.material, {
        sources: [mesh],
        geometries: [geometry],
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
      })
    }
  })

  if (!buckets.size) return

  for (const [material, bucket] of buckets) {
    const merged =
      bucket.geometries.length === 1
        ? bucket.geometries[0]
        : mergeGeometries(bucket.geometries, false)

    if (!merged) {
      // Merge failed — drop the baked copies and keep the original meshes.
      for (const geometry of bucket.geometries) geometry.dispose()
      continue
    }

    for (const mesh of bucket.sources) {
      mesh.parent?.remove(mesh)
      originals.add(mesh.geometry)
    }

    if (options.shared) merged.userData.shared = true

    const mesh = new THREE.Mesh(merged, material)
    mesh.castShadow = bucket.castShadow
    mesh.receiveShadow = bucket.receiveShadow
    group.add(mesh)

    if (bucket.geometries.length > 1) {
      for (const geometry of bucket.geometries) geometry.dispose()
    }
  }

  for (const geometry of originals) geometry.dispose()
  pruneEmptyGroups(group)
}

/**
 * Normalises a geometry so any two of them can be merged: non-indexed, and
 * carrying exactly position / normal / uv.
 */
function bakeGeometry(source: THREE.BufferGeometry) {
  const geometry = source.index ? source.toNonIndexed() : source.clone()

  for (const name of Object.keys(geometry.attributes)) {
    if (name === 'position' || name === 'normal' || name === 'uv') continue
    geometry.deleteAttribute(name)
  }
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
  if (!geometry.getAttribute('uv')) {
    const count = geometry.getAttribute('position').count
    geometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(count * 2), 2),
    )
  }
  geometry.morphAttributes = {}
  geometry.clearGroups()
  return geometry
}

/** Drops the sub-groups that only existed to hold merged-away parts. */
function pruneEmptyGroups(group: THREE.Object3D) {
  for (const child of [...group.children]) {
    if (!(child instanceof THREE.Group)) continue
    pruneEmptyGroups(child)
    if (!child.children.length) group.remove(child)
  }
}
