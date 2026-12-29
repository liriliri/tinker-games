import models from './models'
import { createTreeSpecies } from './treeSpecies'

const species = createTreeSpecies(models.pineTree, {
  profile: {
    seed: 13977,
    crownBase: 2.15,
    spread: 3.25,
    clusterSize: 2.85,
    trunkRadius: 0.24,
    branchCount: 24,
    conifer: true,
  },
  height: 14,
  leaves: 'pine',
  bark: 'pine',
})

export const pineTree = species.model
export const pineTreeGeometry = species.geometries
export const pineBarkMaterial = species.barkMaterial
export const pineLeafMaterial = species.leafMaterial
