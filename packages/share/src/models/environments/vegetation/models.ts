import type { ModelInfo } from '../../types'

const vegetation = {
  category: 'Environments',
  group: 'Vegetation',
}

export default {
  oakTree: { ...vegetation, id: 'oak-tree', name: 'Oak Tree' },
  ashTree: { ...vegetation, id: 'ash-tree', name: 'Ash Tree' },
  aspenTree: { ...vegetation, id: 'aspen-tree', name: 'Aspen Tree' },
  pineTree: { ...vegetation, id: 'pine-tree', name: 'Pine Tree' },
  bush: { ...vegetation, name: 'Bush', id: 'bush' },
  ashShrub: { ...vegetation, name: 'Ash-leaf Shrub', id: 'ash-shrub' },
  aspenShrub: { ...vegetation, name: 'Aspen-leaf Shrub', id: 'aspen-shrub' },
  pineShrub: { ...vegetation, name: 'Pine Shrub', id: 'pine-shrub' },
  hedge: { ...vegetation, name: 'Hedge', id: 'hedge' },
  woodland: { ...vegetation, name: 'Woodland', id: 'woodland' },
} satisfies Record<string, ModelInfo>
