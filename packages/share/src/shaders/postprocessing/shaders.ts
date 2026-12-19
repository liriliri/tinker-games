import type { ShaderInfo } from '../types'

export default {
  grade: {
    id: 'grade',
    name: 'Color Grade',
    category: 'postprocessing',
    type: 'pass',
  },
} as const satisfies Record<string, ShaderInfo>
