import type { ModelInfo } from '../../types'

const pitlane = {
  category: 'Environments',
  group: 'Pit Lane',
  tags: ['racing', 'circuit'],
}

export default {
  garage: { ...pitlane, id: 'pit-garage', name: 'Pit Garage' },
  pitWall: { ...pitlane, id: 'pit-wall', name: 'Pit Wall' },
  pitStack: { ...pitlane, id: 'pit-stack', name: 'Pit Stack' },
  trolley: { ...pitlane, id: 'pit-trolley', name: 'Pit Trolley' },
  tyreBlanket: { ...pitlane, id: 'tyre-blanket', name: 'Tyre Blanket' },
} satisfies Record<string, ModelInfo>
