import type { TextureInfo } from '../types'

export default {
  grass: {
    id: 'grass',
    name: 'Grass',
    category: 'terrain',
    type: 'surface',
    ownership: 'shared',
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
} as const satisfies Record<string, TextureInfo>
