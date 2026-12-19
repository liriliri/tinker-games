import * as THREE from 'three'
import { mergeGeometries as mergeThreeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Geometry baking helpers shared by the model builders.
 *
 * Two kinds live here:
 *
 * - `mergeGroupByMaterial` flattens a whole scene graph into one mesh per
 *   material, which is what keeps a tank kit from costing a thousand draw
 *   calls.
 * - `loft`, `superellipse` and `mergeGeometries` build and combine
 *   geometry directly.
 */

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
        : mergeThreeGeometries(bucket.geometries, false)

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

/** Options accepted by `loft`. */
interface LoftOptions {
  closed?: boolean
  caps?: boolean
}

/**
 * Lofts a surface through an ordered list of cross-sections. Every section must
 * contain the SAME number of points, ordered consistently.
 */
export function loft(
  sections: THREE.Vector3[][],
  o: LoftOptions = {},
): THREE.BufferGeometry {
  const { closed = false, caps = false } = o
  const rows = sections.length
  const cols = sections[0].length
  const ringClosed = closed
  const colCount = ringClosed ? cols + 1 : cols

  const pos = new Float32Array(rows * colCount * 3)
  const uv = new Float32Array(rows * colCount * 2)
  let p = 0,
    t = 0
  for (let r = 0; r < rows; r++) {
    const sec = sections[r]
    for (let c = 0; c < colCount; c++) {
      const v = sec[c % cols]
      pos[p++] = v.x
      pos[p++] = v.y
      pos[p++] = v.z
      uv[t++] = c / (colCount - 1)
      uv[t++] = r / (rows - 1)
    }
  }

  const idx: number[] = []
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < colCount - 1; c++) {
      const a = r * colCount + c
      const b = a + 1
      const d = a + colCount
      const e = d + 1
      // Winding: (ring tangent) x (row direction) must point OUT of the surface.
      idx.push(a, b, d, b, e, d)
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(idx)

  if (caps) {
    // Fan-cap the first and last rings around their centroid.
    const extra: number[] = []
    const positions: number[] = [...pos]
    const uvs: number[] = [...uv]
    const addCap = (ringStart: number, reverse: boolean): void => {
      const cx = new THREE.Vector3()
      for (let c = 0; c < cols; c++) {
        cx.x += pos[(ringStart + c) * 3]
        cx.y += pos[(ringStart + c) * 3 + 1]
        cx.z += pos[(ringStart + c) * 3 + 2]
      }
      cx.divideScalar(cols)
      const ci = positions.length / 3
      positions.push(cx.x, cx.y, cx.z)
      uvs.push(0.5, 0.5)
      for (let c = 0; c < cols; c++) {
        const a = ringStart + c
        const b = ringStart + ((c + 1) % cols)
        if (reverse) extra.push(ci, a, b)
        else extra.push(ci, b, a)
      }
    }
    addCap(0, true)
    addCap((rows - 1) * colCount, false)
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    g.setIndex([...idx, ...extra])
  }

  g.computeVertexNormals()
  return g
}

/** Options accepted by `superellipse`. */
interface SuperellipseOptions {
  centre?: THREE.Vector3
  yScaleTop?: number
  yScaleBottom?: number
  flatBottom?: number
}

/**
 * Builds a closed ring of points for a superellipse ("squircle") cross-section.
 * The workhorse for F1 bodywork: n=2 is an ellipse, n=4 is a rounded box, n=8
 * is nearly rectangular.
 */
export function superellipse(
  count: number,
  halfWidth: number,
  halfHeight: number,
  n = 3,
  {
    centre = new THREE.Vector3(),
    yScaleTop = 1,
    yScaleBottom = 1,
    flatBottom = 0,
  }: SuperellipseOptions = {},
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const ca = Math.cos(a),
      sa = Math.sin(a)
    const x = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / n) * halfWidth
    let y = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / n) * halfHeight
    y *= y >= 0 ? yScaleTop : yScaleBottom
    if (y < 0) y = Math.max(y, -halfHeight * yScaleBottom * (1 - flatBottom))
    pts.push(new THREE.Vector3(centre.x + x, centre.y + y, centre.z))
  }
  return pts
}

/**
 * Merge a list of BufferGeometries that share an attribute layout.
 *
 * Unlike three's own helper this tolerates sources that differ: an indexed
 * one next to a non-indexed one, or one without normals. The result is always
 * indexed and carries position / normal / uv.
 */
export function mergeGeometries(
  list: THREE.BufferGeometry[],
): THREE.BufferGeometry {
  let indexOffset = 0
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    indices: number[] = []
  for (const g of list) {
    // Both branches handle an indexed AND a non-indexed source, so nothing
    // needs converting first.
    const gg = g
    const pos = gg.getAttribute('position')
    const nor = gg.getAttribute('normal')
    const uv = gg.getAttribute('uv')
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      if (nor) normals.push(nor.getX(i), nor.getY(i), nor.getZ(i))
      if (uv) uvs.push(uv.getX(i), uv.getY(i))
      else uvs.push(0, 0)
    }
    const idx = gg.index
    if (idx)
      for (let i = 0; i < idx.count; i++)
        indices.push(idx.getX(i) + indexOffset)
    else for (let i = 0; i < pos.count; i++) indices.push(i + indexOffset)
    indexOffset += pos.count
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  if (normals.length)
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  out.setIndex(indices)
  if (!normals.length) out.computeVertexNormals()
  return out
}
