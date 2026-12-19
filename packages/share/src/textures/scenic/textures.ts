import type { TextureInfo } from '../types'

export default {
  garageInterior: {
    id: 'garage-interior',
    name: 'Garage Interior Sheet',
    category: 'scenic',
    type: 'sprite',
    ownership: 'shared',
  },
} as const satisfies Record<string, TextureInfo>
