import type { ModelInfo } from '../../types'
export default {
  parkedCar: {
    name: 'Parked Car',
    id: 'parked-car',
    category: 'Vehicles',
    group: 'Traffic',
  },
  coach: { name: 'Coach', id: 'coach', category: 'Vehicles', group: 'Traffic' },
} satisfies Record<string, ModelInfo>
