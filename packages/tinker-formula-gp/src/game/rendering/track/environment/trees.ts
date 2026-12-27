import * as THREE from 'three'
import { assets } from 'tinker-share/lib/models/assets'
import {
  broadleafBarkMaterial,
  broadleafLeafMaterial,
  broadleafTree,
  type BroadleafSpecies,
} from 'tinker-share/models/environments/tree/broadleafTree'
import { ashShrubGeometry } from 'tinker-share/models/environments/vegetation/shrubs'
import { aerialPerspective } from './foliage'

interface TreeInstance {
  species: BroadleafSpecies | 'shrub'
  matrix: THREE.Matrix4
  tint: THREE.Color
  // Behind the front rows: always use the simplified geometry.
  back?: boolean
}

function treeModel(kind: TreeInstance['species']) {
  return kind === 'shrub' ? ashShrubGeometry() : broadleafTree(kind)
}

export function treeLevels(name: string) {
  const [part, kind] = name.split('-')
  const model = treeModel(kind as TreeInstance['species'])
  const key = part === 'Canopy' ? 'leaves' : 'branches'
  return [model.close[key], model.near[key], model.far[key]]
}

export function treeFoliage(leafKind: BroadleafSpecies) {
  return assets.material(`env/broadleaf/foliage/${leafKind}`, () =>
    aerialPerspective(broadleafLeafMaterial(leafKind), {
      key: 'tree-leaves',
    }),
  )
}

export function solidTreeFoliage() {
  return assets.material('env/broadleaf/solid-foliage', () =>
    aerialPerspective(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness: 0.94,
      }),
      { key: 'solid-tree-leaves' },
    ),
  )
}

export function addTrees(
  group: THREE.Group,
  trees: TreeInstance[],
  low: boolean,
) {
  const bark = assets.material('env/broadleaf/bark', () =>
    aerialPerspective(broadleafBarkMaterial(), { key: 'tree-bark' }),
  )
  for (const species of ['oak', 'ash', 'shrub'] as const) {
    for (const back of [false, true]) {
      const instances = trees.filter(
        (tree) => tree.species === species && !!tree.back === back,
      )
      if (!instances.length) continue
      const far = low || back
      const model = treeModel(species)
      const leafKind = species === 'shrub' ? 'ash' : species
      const geometries = far ? model.far : model.near
      const foliage = treeFoliage(leafKind)
      for (const part of ['branches', 'leaves'] as const) {
        const leaves = part === 'leaves'
        const mesh = new THREE.InstancedMesh(
          geometries[part],
          leaves ? foliage : bark,
          instances.length,
        )
        // Only the detailed batches need a geometry switch.
        mesh.name = `${leaves ? 'Canopy' : 'TreeTrunks'}-${species}${far ? '-low' : ''}`
        mesh.castShadow = true
        mesh.receiveShadow = true
        instances.forEach(({ matrix, tint }, i) => {
          mesh.setMatrixAt(i, matrix)
          if (leaves) mesh.setColorAt(i, tint)
        })
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
        group.add(mesh)
      }
    }
  }
}
