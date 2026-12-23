import * as THREE from 'three'
import { assets } from 'tinker-share/lib/models/assets'
import {
  broadleafBarkMaterial,
  broadleafLeafMaterial,
  broadleafTree,
  type BroadleafSpecies,
} from 'tinker-share/models/environments/tree/broadleafTree'
import { aerialPerspective } from './foliage'

interface TreeInstance {
  species: BroadleafSpecies
  matrix: THREE.Matrix4
  tint: THREE.Color
}

export function distantTreeGeometry(name: string): THREE.BufferGeometry {
  const [part, species] = name.split('-')
  return broadleafTree(species as BroadleafSpecies).far[
    part === 'Canopy' ? 'leaves' : 'branches'
  ]
}

export function addTrees(
  group: THREE.Group,
  trees: TreeInstance[],
  low: boolean,
) {
  const bark = assets.material('env/broadleaf/bark', () =>
    aerialPerspective(broadleafBarkMaterial(), { key: 'tree-bark' }),
  )
  for (const species of ['oak', 'ash'] as const) {
    const instances = trees.filter((tree) => tree.species === species)
    if (!instances.length) continue
    const model = broadleafTree(species)
    const geometries = low ? model.far : model.near
    const foliage = assets.material(`env/broadleaf/foliage/${species}`, () =>
      aerialPerspective(broadleafLeafMaterial(species), { key: 'tree-leaves' }),
    )
    for (const part of ['branches', 'leaves'] as const) {
      const leaves = part === 'leaves'
      const mesh = new THREE.InstancedMesh(
        geometries[part],
        leaves ? foliage : bark,
        instances.length,
      )
      // Only the detailed batches need a geometry switch.
      mesh.name = `${leaves ? 'Canopy' : 'TreeTrunks'}-${species}${low ? '-low' : ''}`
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
