import type { ModelInfo } from '../../types'

const pitlane = {
  category: 'Environments',
  group: 'Pit Lane',
  tags: ['racing', 'circuit'],
}

export default {
  garageShell: { ...pitlane, id: 'garage-shell', name: 'Pit Garage Shell' },
  garageInterior: {
    ...pitlane,
    id: 'garage-interior',
    name: 'Pit Garage Interior',
  },
  garageFitout: { ...pitlane, id: 'garage-fitout', name: 'Pit Garage Fitout' },
  pitWall: { ...pitlane, id: 'pit-wall', name: 'Pit Wall' },
  pitStack: { ...pitlane, id: 'pit-stack', name: 'Pit Stack' },
  trolley: { ...pitlane, id: 'pit-trolley', name: 'Pit Trolley' },
  tyreBlanket: { ...pitlane, id: 'tyre-blanket', name: 'Tyre Blanket' },
  wheelGun: { ...pitlane, id: 'wheel-gun', name: 'Wheel Gun' },
} satisfies Record<string, ModelInfo>
