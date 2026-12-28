import type { ModelInfo } from '../../types'

const traffic = (id: string, name: string, tags: string[]): ModelInfo => ({
  id,
  name,
  category: 'Vehicles',
  group: 'Road Traffic',
  tags,
  preview: { yaw: Math.PI / 3, elevation: 0.3 },
})

export default {
  stationWagon: traffic('station-wagon', 'Station Wagon', ['estate', 'car']),
  crossoverSuv: traffic('crossover-suv', 'Crossover SUV', ['crossover', 'car']),
  cargoVan: traffic('cargo-van', 'Cargo Van', ['modern', 'delivery']),
}
