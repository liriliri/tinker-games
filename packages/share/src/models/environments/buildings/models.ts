import type { ModelInfo } from '../../types'

const buildings = {
  category: 'Environments',
  group: 'Buildings',
  tags: ['building', 'architecture'],
}

export default {
  logisticsWarehouse: {
    ...buildings,
    id: 'logistics-warehouse',
    name: 'Logistics Warehouse',
    tags: [...buildings.tags, 'loading dock', 'storage'],
  },
  guardBooth: {
    ...buildings,
    id: 'guard-booth',
    name: 'Guard Booth',
    tags: [...buildings.tags, 'security', 'gatehouse'],
    preview: { yaw: -0.62, elevation: 0.24 },
  },
  concessionKiosk: {
    ...buildings,
    id: 'concession-kiosk',
    name: 'Concession Kiosk',
    tags: [...buildings.tags, 'food', 'concessions'],
    preview: { yaw: -0.62, elevation: 0.29 },
  },
  publicRestroom: {
    ...buildings,
    id: 'public-restroom',
    name: 'Public Restroom',
    tags: [...buildings.tags, 'toilet', 'facilities'],
    preview: { yaw: -0.48, elevation: 0.24 },
  },
  campServiceStation: {
    ...buildings,
    id: 'camp-service-station',
    name: 'Camp Service Station',
    tags: [...buildings.tags, 'camping', 'information', 'supplies'],
    preview: { yaw: -0.48, elevation: 0.28 },
  },
  hotel: {
    ...buildings,
    id: 'circuit-hotel',
    name: 'Circuit Hotel',
    tags: [...buildings.tags, 'hotel', 'hospitality'],
  },
} satisfies Record<string, ModelInfo>
