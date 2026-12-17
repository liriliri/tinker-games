import type { ModelInfo } from '../../types'

const reef = {
  category: 'Environments',
  group: 'Reef',
  tags: ['underwater', 'ocean'],
}
export default {
  reefGarden: { ...reef, id: 'reef-garden', name: 'Reef Garden' },
  fishSchool: {
    ...reef,
    id: 'fish-school',
    name: 'Fish School',
    preview: { yaw: Math.PI / 2 },
  },
} satisfies Record<string, ModelInfo>
