import type { ShaderInfo } from '../types'

export default {
  sea: { id: 'sea', name: 'Sea', category: 'water', type: 'shader' },
  river: { id: 'river', name: 'River', category: 'water', type: 'shader' },
} as const satisfies Record<string, ShaderInfo>
