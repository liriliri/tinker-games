import models from './models'
import { createTreeSpecies } from './treeSpecies'

export const aspenTree = createTreeSpecies(models.aspenTree, {
  profile: {
    seed: 18020,
    crownBase: 4.8,
    spread: 2.1,
    clusterSize: 1.75,
    trunkRadius: 0.17,
    branchCount: 10,
  },
  height: 13,
  leaves: new URL('./assets/aspen_leaves.webp', import.meta.url).href,
  barkColor: new URL('./assets/birch_bark_color.webp', import.meta.url).href,
  barkNormal: new URL('./assets/birch_bark_normal.webp', import.meta.url).href,
}).model
