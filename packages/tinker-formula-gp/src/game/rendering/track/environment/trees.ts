import * as THREE from 'three'
import { assets } from 'tinker-share/models/share/assets'
import { Billboard, Tree, TreePreset } from '@dgreenheck/ez-tree'
import { aerialPerspective } from './foliage'

const presets = { oak: TreePreset['Oak Medium'], ash: TreePreset['Ash Medium'] }
type Species = keyof typeof presets

interface TreeInstance {
  species: Species
  matrix: THREE.Matrix4
  tint: THREE.Color
}

function generateTree(species: Species, far: boolean) {
  const tree = new Tree()
  // The package types require a TreeOptions instance, but copy accepts plain preset data.
  tree.options.copy(presets[species] as Parameters<typeof tree.options.copy>[0])
  tree.options.bark.textured = false
  tree.options.branch.children[1] = 3
  tree.options.branch.children[2] = 1
  tree.options.branch.sections = { 0: 6, 1: 3, 2: 2, 3: 1 }
  tree.options.branch.segments = far
    ? { 0: 4, 1: 3, 2: 3, 3: 3 }
    : { 0: 6, 1: 4, 2: 3, 3: 3 }
  tree.options.leaves.count = 8
  // Keep the growth settings and seed identical so LOD preserves branch positions.
  tree.options.leaves.billboard = far ? Billboard.Single : Billboard.Double
  tree.generate()
  const bark = tree.branchesMesh.material as THREE.MeshPhongMaterial
  const foliage = tree.leavesMesh.material as THREE.MeshPhongMaterial
  const leafMap = foliage.map
  bark.dispose()
  foliage.dispose()
  return {
    branches: tree.branchesMesh.geometry,
    leaves: tree.leavesMesh.geometry,
    leafMap,
  }
}

function treeGeometries(species: Species) {
  return assets.get(
    `env/ez-tree/${species}`,
    () => {
      const near = generateTree(species, false)
      const far = generateTree(species, true)
      near.leaves.computeBoundingBox()
      // Match the scale used by the track's existing placement transforms.
      const scale = 10 / near.leaves.boundingBox!.max.y
      for (const geometry of [
        near.branches,
        near.leaves,
        far.branches,
        far.leaves,
      ]) {
        geometry.scale(scale, scale, scale)
      }
      return { near, far }
    },
    ({ near, far }) => {
      for (const geometry of [
        near.branches,
        near.leaves,
        far.branches,
        far.leaves,
      ]) {
        geometry.dispose()
      }
    },
  )
}

export function distantTreeGeometry(name: string): THREE.BufferGeometry {
  const [part, species] = name.split('-')
  return treeGeometries(species as Species).far[
    part === 'Canopy' ? 'leaves' : 'branches'
  ]
}

export function addTrees(
  group: THREE.Group,
  trees: TreeInstance[],
  low: boolean,
) {
  const bark = assets.material('env/ez-tree/bark', () =>
    aerialPerspective(
      new THREE.MeshStandardMaterial({
        color: 0x514337,
        roughness: 0.96,
      }),
      { key: 'tree-bark' },
    ),
  )
  for (const species of ['oak', 'ash'] as const) {
    const instances = trees.filter((tree) => tree.species === species)
    if (!instances.length) continue
    const geometries = treeGeometries(species)[low ? 'far' : 'near']
    const foliage = assets.material(`env/ez-tree/foliage/${species}`, () =>
      aerialPerspective(
        new THREE.MeshStandardMaterial({
          color: species === 'oak' ? 0xc4cca8 : 0xd3dbb9,
          map: geometries.leafMap,
          alphaTest: 0.45,
          side: THREE.DoubleSide,
          roughness: 0.95,
        }),
        { key: 'tree-leaves' },
      ),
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
