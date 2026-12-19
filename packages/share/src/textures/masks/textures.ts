import type { TextureInfo } from '../types'

export default {
  leaf: {
    id: 'leaf',
    name: 'Leaf Mask',
    category: 'masks',
    type: 'mask',
    ownership: 'owned',
  },
  wetness: {
    id: 'wetness',
    name: 'Wetness Mask',
    category: 'masks',
    type: 'mask',
    ownership: 'owned',
  },
} as const satisfies Record<string, TextureInfo>
