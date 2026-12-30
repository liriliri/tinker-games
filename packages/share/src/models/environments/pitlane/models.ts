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
    group: 'Infield Buildings',
    id: 'team-garage',
    name: 'Team Garage',
  },
  logisticsWarehouse: {
    ...pitlane,
    group: 'Infield Buildings',
    id: 'logistics-warehouse',
    name: 'Logistics Warehouse',
    tags: [...pitlane.tags, 'loading dock', 'storage'],
  },
  teamReception: {
    ...pitlane,
    group: 'Infield Buildings',
    id: 'team-reception',
    name: 'Team Reception',
    tags: [...pitlane.tags, 'hospitality', 'office'],
    preview: { yaw: -0.62, elevation: 0.28 },
  },
  guardBooth: {
    ...pitlane,
    group: 'Infield Buildings',
    id: 'guard-booth',
    name: 'Guard Booth',
    tags: [...pitlane.tags, 'security', 'gatehouse'],
    preview: { yaw: -0.62, elevation: 0.24 },
  },
  concessionKiosk: {
    ...pitlane,
    group: 'Infield Buildings',
    id: 'concession-kiosk',
    name: 'Concession Kiosk',
    tags: [...pitlane.tags, 'food', 'concessions'],
    preview: { yaw: -0.62, elevation: 0.29 },
  },
  publicRestroom: {
    ...pitlane,
    group: 'Infield Buildings',
    id: 'public-restroom',
    name: 'Public Restroom',
    tags: [...pitlane.tags, 'toilet', 'facilities'],
    preview: { yaw: -0.48, elevation: 0.24 },
  },
  campServiceStation: {
    ...pitlane,
    group: 'Infield Buildings',
    id: 'camp-service-station',
    name: 'Camp Service Station',
    tags: [...pitlane.tags, 'camping', 'information', 'supplies'],
    preview: { yaw: -0.48, elevation: 0.28 },
  },
  pitWall: { ...pitlane, id: 'pit-wall', name: 'Pit Wall' },
  pitStack: { ...pitlane, id: 'pit-stack', name: 'Pit Stack' },
  trolley: { ...pitlane, id: 'pit-trolley', name: 'Pit Trolley' },
  tyreBlanket: { ...pitlane, id: 'tyre-blanket', name: 'Tyre Blanket' },
} satisfies Record<string, ModelInfo>
