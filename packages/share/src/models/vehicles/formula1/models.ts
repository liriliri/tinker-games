import type { ModelInfo } from '../../types'

const common = {
  category: 'Vehicles',
  group: 'Open-wheel',
  tags: ['racing', 'open-wheel', 'f1'],
  preview: { yaw: Math.PI / 4, elevation: 0.24 },
}
export default {
  w17: { ...common, id: 'w17', name: 'Mercedes W17' },
  sf26: { ...common, id: 'sf26', name: 'Ferrari SF-26' },
  mcl40: { ...common, id: 'mcl40', name: 'McLaren MCL40' },
  rb22: { ...common, id: 'rb22', name: 'Red Bull RB22' },
} satisfies Record<string, ModelInfo>
