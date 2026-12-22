import type { TextureInfo } from '../types'

export default {
  treeMass: {
    id: 'tree-mass',
    name: 'Woodland',
    category: 'terrain',
    type: 'sprite',
    ownership: 'owned',
  },
  grassBlade: {
    id: 'grass-blade',
    name: 'Grass Blades',
    category: 'terrain',
    type: 'sprite',
    ownership: 'owned',
  },
  grass: {
    id: 'grass',
    name: 'Grass',
    category: 'terrain',
    type: 'surface',
    ownership: 'shared',
  },
  grassGround: {
    id: 'grass-ground',
    name: 'Grass Ground',
    category: 'terrain',
    type: 'photo',
    ownership: 'owned',
    preview: { normalScale: 1, tiles: 2 },
  },
  gravel: {
    id: 'gravel',
    name: 'Gravel',
    category: 'terrain',
    type: 'surface',
    ownership: 'shared',
  },
  rock: {
    id: 'rock',
    name: 'Rock',
    category: 'terrain',
    type: 'surface',
    ownership: 'owned',
    preview: { normalScale: 0.45 },
  },
  sand: {
    id: 'sand',
    name: 'Sand',
    category: 'terrain',
    type: 'photo',
    ownership: 'owned',
    preview: { normalScale: 0.6 },
  },
  snow: {
    id: 'snow',
    name: 'Snow',
    category: 'terrain',
    type: 'photo',
    ownership: 'owned',
    preview: { normalScale: 1.2 },
  },
} as const satisfies Record<string, TextureInfo>
