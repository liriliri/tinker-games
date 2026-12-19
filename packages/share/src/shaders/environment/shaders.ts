import type { ShaderInfo } from '../types'

export default {
  sky: { id: 'sky', name: 'Sky', category: 'environment', type: 'shader' },
  canopy: {
    id: 'canopy',
    name: 'Tree Canopy',
    category: 'environment',
    type: 'patch',
  },
} as const satisfies Record<string, ShaderInfo>
