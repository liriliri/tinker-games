import { createTreeSpecies } from '../tree/treeSpecies'
import models from './models'

const ash = createTreeSpecies(models.ashShrub, {
  bark: 'oak',
  height: 1.35,
  profile: {
    shrub: true,
    seed: 45590,
    crownBase: 0.38,
    spread: 3.6,
    clusterSize: 2.45,
    trunkRadius: 0.13,
    branchCount: 7,
  },
  leaves: 'ash',
})
export const ashShrub = ash.model
export const ashShrubGeometry = ash.geometries

export const aspenShrub = createTreeSpecies(models.aspenShrub, {
  bark: 'oak',
  height: 1.85,
  profile: {
    shrub: true,
    seed: 45590,
    crownBase: 0.52,
    spread: 2.65,
    clusterSize: 2.1,
    trunkRadius: 0.11,
    branchCount: 10,
  },
  leaves: 'aspen',
}).model

export const pineShrub = createTreeSpecies(models.pineShrub, {
  bark: 'oak',
  height: 1.1,
  profile: {
    shrub: true,
    conifer: true,
    seed: 31343,
    crownBase: 0.22,
    spread: 4.8,
    clusterSize: 2.8,
    trunkRadius: 0.17,
    branchCount: 13,
  },
  leaves: 'pine',
}).model
