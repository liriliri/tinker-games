import type { ModelInfo } from '../../types'
export default {
  figure: {
    name: 'Male Figure',
    id: 'figure',
    category: 'Characters',
    group: 'People',
  },
  femaleFigure: {
    name: 'Female Figure',
    id: 'female-figure',
    category: 'Characters',
    group: 'People',
  },
} satisfies Record<string, ModelInfo>
