import type { ModelInfo } from '../../types'
export default {
  hotel: {
    name: 'Circuit Hotel',
    id: 'circuit-hotel',
    category: 'Environments',
    group: 'City',
  },
  building: {
    name: 'City Building',
    id: 'city-building',
    category: 'Environments',
    group: 'City',
  },
} satisfies Record<string, ModelInfo>
