import type { ShaderInfo } from '../types'

export default {
  groundProbe: {
    id: 'ground-probe',
    name: 'Ground Probe',
    category: 'lighting',
    type: 'patch',
  },
} as const satisfies Record<string, ShaderInfo>
