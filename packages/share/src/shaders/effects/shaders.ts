import type { ShaderInfo } from '../types'

export default {
  explosion: {
    id: 'explosion',
    name: 'Explosion',
    category: 'effects',
    type: 'shader',
  },
} as const satisfies Record<string, ShaderInfo>
