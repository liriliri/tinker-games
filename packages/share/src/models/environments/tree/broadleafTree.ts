import models from './models'
import { createTreeSpecies } from './treeSpecies'

const profiles = {
  oak: {
    seed: 35729,
    crownBase: 3.3,
    spread: 3.5,
    clusterSize: 2.3,
    trunkRadius: 0.29,
    branchCount: 8,
  },
  ash: {
    seed: 36330,
    crownBase: 4.0,
    spread: 2.75,
    clusterSize: 1.9,
    trunkRadius: 0.23,
    branchCount: 8,
  },
}

const bark = {
  barkColor: new URL('./assets/oak_bark_color.webp', import.meta.url).href,
  barkNormal: new URL('./assets/oak_bark_normal.webp', import.meta.url).href,
}

const species = {
  oak: createTreeSpecies(models.oakTree, {
    ...bark,
    profile: profiles.oak,
    leaves: new URL('./assets/oak_leaves.webp', import.meta.url).href,
  }),
  ash: createTreeSpecies(models.ashTree, {
    ...bark,
    profile: profiles.ash,
    leaves: new URL('./assets/ash_leaves.webp', import.meta.url).href,
  }),
}

export type BroadleafSpecies = keyof typeof species
export const oakTree = species.oak.model
export const ashTree = species.ash.model
export const broadleafBarkMaterial = species.oak.barkMaterial

export function broadleafTree(kind: BroadleafSpecies) {
  return species[kind].geometries()
}

export function broadleafLeafMaterial(kind: BroadleafSpecies) {
  return species[kind].leafMaterial()
}

export async function loadBroadleafTextures(...kinds: BroadleafSpecies[]) {
  await Promise.all(kinds.map((kind) => species[kind].ready()))
}
