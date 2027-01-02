import * as THREE from 'three'
import { assets } from 'tinker-share/lib/models/assets'
import {
  broadleafBarkMaterial,
  broadleafLeafMaterial,
  broadleafTree,
  type BroadleafSpecies,
} from 'tinker-share/models/environments/vegetation/broadleafTree'
import {
  pineBarkMaterial,
  pineLeafMaterial,
  pineTreeGeometry,
} from 'tinker-share/models/environments/vegetation/pineTree'
import { ashShrubGeometry } from 'tinker-share/models/environments/vegetation/shrubs'
import { aerialPerspective } from './foliage'

interface TreeInstance {
  species: BroadleafSpecies | 'pine' | 'shrub'
  matrix: THREE.Matrix4
  tint: THREE.Color
  // Behind the front rows: always use the simplified geometry.
  back?: boolean
}

export function treeModel(kind: TreeInstance['species']) {
  if (kind === 'pine') return pineTreeGeometry()
  return kind === 'shrub' ? ashShrubGeometry() : broadleafTree(kind)
}

export function treeLevels(name: string) {
  const [part, kind] = name.split('-')
  const model = treeModel(kind as TreeInstance['species'])
  const key = part === 'Canopy' ? 'leaves' : 'branches'
  return [model.texturedClose[key], model.near[key], model.far[key]]
}

export function treeFoliage(leafKind: BroadleafSpecies | 'pine') {
  return assets.material(`env/tree/foliage/${leafKind}`, () => {
    const pine = leafKind === 'pine'
    const material = pine ? pineLeafMaterial() : broadleafLeafMaterial(leafKind)
    return aerialPerspective(material, {
      key: 'tree-leaves',
    })
  })
}

function treeBark(species: TreeInstance['species']) {
  const kind = species === 'pine' ? 'pine' : 'broadleaf'
  return assets.material(`env/tree/bark/${kind}`, () =>
    aerialPerspective(
      kind === 'pine' ? pineBarkMaterial() : broadleafBarkMaterial(),
      { key: 'tree-bark' },
    ),
  )
}

const SPECIES = ['oak', 'ash', 'pine', 'shrub'] as const

export function addTrees(
  group: THREE.Group,
  trees: TreeInstance[],
  low: boolean,
) {
  const buckets = new Map<string, TreeInstance[]>()
  for (let i = 0; i < trees.length; i++) {
    const tree = trees[i]
    const key = `${tree.species}:${tree.back ? 1 : 0}`
    let list = buckets.get(key)
    if (!list) buckets.set(key, (list = []))
    list.push(tree)
  }
  for (const species of SPECIES) {
    for (const back of [false, true]) {
      const instances = buckets.get(`${species}:${back ? 1 : 0}`)
      if (!instances?.length) continue
      const far = low || back
      const model = treeModel(species)
      const leafKind = species === 'shrub' ? 'ash' : species
      const geometries = low ? model.far : model.near
      const foliage = treeFoliage(leafKind)
      const bark = treeBark(species)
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
