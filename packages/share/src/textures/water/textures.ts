import type { TextureInfo } from '../types'

export default {
  seaDetail: {
    id: 'sea-detail',
    name: 'Sea Detail',
    category: 'water',
    type: 'mask',
    ownership: 'owned',
  },
} as const satisfies Record<string, TextureInfo>
