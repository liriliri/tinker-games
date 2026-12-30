import type { ModelInfo } from '../../types'
export default {
  building: {
    name: 'City Building',
    id: 'city-building',
    category: 'Environments',
    group: 'City',
  },
  parkingLot: {
    name: 'Parking Lot',
    id: 'parking-lot',
    category: 'Environments',
    group: 'City',
    preview: { yaw: -0.55, elevation: 0.55 },
  },
} satisfies Record<string, ModelInfo>
