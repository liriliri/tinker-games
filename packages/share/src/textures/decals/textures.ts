import type { TextureInfo } from '../types'

export default {
  crater: {
    id: 'crater',
    name: 'Crater',
    category: 'decals',
    type: 'decal',
    ownership: 'owned',
  },
} as const satisfies Record<string, TextureInfo>
