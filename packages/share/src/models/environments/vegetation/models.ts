import type { ModelInfo } from '../../types'

const vegetation = {
  category: 'Environments',
  group: 'Vegetation',
}

export default {
  bush: { ...vegetation, name: 'Bush', id: 'bush' },
  ashShrub: { ...vegetation, name: 'Ash-leaf Shrub', id: 'ash-shrub' },
  aspenShrub: { ...vegetation, name: 'Aspen-leaf Shrub', id: 'aspen-shrub' },
  pineShrub: { ...vegetation, name: 'Pine Shrub', id: 'pine-shrub' },
  hedge: { ...vegetation, name: 'Hedge', id: 'hedge' },
  woodland: { ...vegetation, name: 'Woodland', id: 'woodland' },
  grassClump: { ...vegetation, name: 'Grass Clump', id: 'grass-clump' },
} satisfies Record<string, ModelInfo>
