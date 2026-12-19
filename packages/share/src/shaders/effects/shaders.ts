import type { ShaderInfo } from '../types'

export default {
  tyreDeformation: {
    id: 'tyre-deformation',
    name: 'Tyre Deformation',
    category: 'effects',
    type: 'patch',
  },
  explosion: {
    id: 'explosion',
    name: 'Explosion',
    category: 'effects',
    type: 'shader',
  },
} as const satisfies Record<string, ShaderInfo>
