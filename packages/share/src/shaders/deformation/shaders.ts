import type { ShaderInfo } from '../types'

export default {
  tyreDeformation: {
    id: 'tyre-deformation',
    name: 'Tyre Deformation',
    category: 'deformation',
    type: 'patch',
  },
} as const satisfies Record<string, ShaderInfo>
