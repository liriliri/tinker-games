import type { ModelInfo } from '../../types'

const trees = {
  category: 'Environments',
  group: 'Trees',
}

export default {
  oakTree: { ...trees, id: 'oak-tree', name: 'Oak Tree' },
  ashTree: { ...trees, id: 'ash-tree', name: 'Ash Tree' },
  aspenTree: { ...trees, id: 'aspen-tree', name: 'Aspen Tree' },
  pineTree: { ...trees, id: 'pine-tree', name: 'Pine Tree' },
} satisfies Record<string, ModelInfo>
