import type { ModelInfo } from '../../types'

const pitlane = {
  category: 'Environments',
  group: 'Pit Lane',
  tags: ['racing', 'circuit'],
}

export default {
  garage: { ...pitlane, id: 'pit-garage', name: 'Pit Garage' },
  teamGarage: {
    ...pitlane,
    id: 'team-garage',
    name: 'Team Garage',
    tags: [...pitlane.tags, 'garage', 'workshop'],
  },
  teamReception: {
    ...pitlane,
    id: 'team-reception',
    name: 'Team Reception',
    tags: [...pitlane.tags, 'hospitality', 'office'],
    preview: { yaw: -0.62, elevation: 0.28 },
  },
  pitWall: { ...pitlane, id: 'pit-wall', name: 'Pit Wall' },
  trolley: { ...pitlane, id: 'pit-trolley', name: 'Pit Trolley' },
  spareWheelRack: {
    ...pitlane,
    id: 'spare-wheel-rack',
    name: 'Spare Wheel Rack',
  },
} satisfies Record<string, ModelInfo>
