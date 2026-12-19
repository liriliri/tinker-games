import type { TextureInfo } from '../types'

export default {
  facade: {
    id: 'facade',
    name: 'Building Facade',
    category: 'scenic',
    type: 'sprite',
    ownership: 'owned',
  },
  garageInterior: {
    id: 'garage-interior',
    name: 'Garage Interior Sheet',
    category: 'scenic',
    type: 'sprite',
    ownership: 'shared',
  },
} as const satisfies Record<string, TextureInfo>
