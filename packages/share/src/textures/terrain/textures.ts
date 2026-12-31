import type { TextureInfo } from '../types'

export default {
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
  turf: {
    id: 'turf',
    name: 'Turf',
    category: 'terrain',
    type: 'surface',
    ownership: 'owned',
    preview: { normalScale: 1, tiles: 2 },
  },
} as const satisfies Record<string, TextureInfo>
