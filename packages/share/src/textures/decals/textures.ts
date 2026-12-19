import type { TextureInfo } from '../types'

export default {
  gridBox: {
    id: 'grid-box',
    name: 'Starting Grid',
    category: 'decals',
    type: 'sprite',
    ownership: 'owned',
  },
  crater: {
    id: 'crater',
    name: 'Crater',
    category: 'decals',
    type: 'decal',
    ownership: 'owned',
  },
} as const satisfies Record<string, TextureInfo>
