import type { ModelInfo } from '../../types'

export default {
  formula1: {
    id: 'formula-1',
    name: 'Formula 1',
    category: 'Vehicles',
    group: 'Open-wheel',
    tags: ['racing', 'open-wheel', 'f1'],
    preview: { yaw: Math.PI / 4, elevation: 0.24 },
  },
} satisfies Record<string, ModelInfo>
