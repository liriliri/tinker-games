import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const BUILDING_GROUPS = [
  'StreetBuildings',
  'InfieldPaddock',
  'HotelAndParking',
  'InfieldBuildings',
  'TracksideFurniture',
  'Towers',
  'PedestrianCrossing',
]
const CELL_SIZE = 128

/** Merge nearby rigid building parts with identical materials and vertex layouts. */
export function batchScenery(
  root: THREE.Object3D,
  signal: AbortSignal,
): number {
  const geometries: THREE.BufferGeometry[] = []
  const center = new THREE.Vector3()
  const inverse = new THREE.Matrix4()
  const transform = new THREE.Matrix4()
  let saved = 0
  root.updateWorldMatrix(true, true)
  for (const name of BUILDING_GROUPS) {
    const group = root.getObjectByName(name)
    if (!group) continue
    inverse.copy(group.matrixWorld).invert()
    const buckets = new Map<string, THREE.Mesh[]>()
    group.traverseVisible((object) => {
      if (
        !(object instanceof THREE.Mesh) ||
        object.constructor !== THREE.Mesh ||
        object.children.length ||
        Object.keys(object.userData).length ||
        !(object.material instanceof THREE.MeshStandardMaterial) ||
        object.material.transparent ||
        !object.frustumCulled ||
        object.matrixWorld.determinant() <= 0
      )
        return

      const geometry: THREE.BufferGeometry = object.geometry
      if (
        geometry.groups.length > 1 ||
        geometry.drawRange.start !== 0 ||
        geometry.drawRange.count !== Infinity ||
        Object.keys(geometry.morphAttributes).length
      )
        return
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      geometry.boundingBox!.getCenter(center).applyMatrix4(object.matrixWorld)
      const attributes = Object.entries(geometry.attributes)
      if (attributes.some(([, a]) => !(a instanceof THREE.BufferAttribute)))
        return
      const layout = attributes
        .map(([name, a]) =>
          [name, a.itemSize, a.normalized, a.array.constructor.name].join(':'),
        )
        .sort()
        .join(',')
      const key = [
        Math.floor(center.x / CELL_SIZE),
        Math.floor(center.z / CELL_SIZE),
        object.material.uuid,
        layout,
        Number(!!geometry.index),
        object.layers.mask,
        object.renderOrder,
        Number(object.receiveShadow),
      ].join('/')
      const bucket = buckets.get(key)
      if (bucket) bucket.push(object)
      else buckets.set(key, [object])
    })
    for (const meshes of buckets.values()) {
      if (meshes.length < 2) continue
      const parts = meshes.map((mesh) =>
        mesh.geometry
          .clone()
          .applyMatrix4(transform.multiplyMatrices(inverse, mesh.matrixWorld)),
      )
      const geometry = mergeGeometries(parts)
      for (const part of parts) part.dispose()
      if (!geometry) continue
      geometry.computeBoundingSphere()
      const source = meshes[0]
      const batch = new THREE.Mesh(geometry, source.material)
      batch.name = 'Building batch'
      batch.receiveShadow = source.receiveShadow
      batch.layers.mask = source.layers.mask
      batch.renderOrder = source.renderOrder
      group.add(batch)
      for (const mesh of meshes) mesh.removeFromParent()
      geometries.push(geometry)
      saved += meshes.length - 1
    }
  }
  signal.addEventListener(
    'abort',
    () => {
      for (const geometry of geometries) geometry.dispose()
    },
    { once: true },
  )
  return saved
}
