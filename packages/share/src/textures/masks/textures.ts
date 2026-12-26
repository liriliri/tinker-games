import type { TextureInfo } from '../types'

export default {
  lensDirt: {
    id: 'lens-dirt',
    name: 'Lens Dirt',
    category: 'masks',
    type: 'mask',
    ownership: 'owned',
  },
  seaDetail: {
    id: 'sea-detail',
    name: 'Sea Detail',
    category: 'masks',
    type: 'mask',
    ownership: 'owned',
  },
  swirlNormal: {
    id: 'swirl-normal',
    name: 'Swirl Normal',
    category: 'masks',
    type: 'mask',
    ownership: 'owned',
  },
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
