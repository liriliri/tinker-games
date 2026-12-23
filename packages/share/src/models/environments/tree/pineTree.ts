import models from './models'
import { createTreeSpecies } from './treeSpecies'

export const pineTree = createTreeSpecies(models.pineTree, {
  profile: {
    seed: 13977,
    crownBase: 2.15,
    spread: 3.25,
    clusterSize: 2.45,
    trunkRadius: 0.24,
    branchCount: 24,
    conifer: true,
  },
  height: 14,
  leaves: new URL('./assets/pine_leaves.webp', import.meta.url).href,
  barkColor: new URL('./assets/pine_bark_color.webp', import.meta.url).href,
  barkNormal: new URL('./assets/pine_bark_normal.webp', import.meta.url).href,
}).model
