import type { ShaderInfo } from '../types'

export default {
  groundProbe: {
    id: 'ground-probe',
    name: 'Ground Probe',
    category: 'lighting',
    type: 'patch',
  },
  trackProbeBlend: {
    id: 'track-probe-blend',
    name: 'Track Probe Blend',
    category: 'lighting',
    type: 'shader',
    tags: ['ibl', 'probe', 'hdr', 'lighting'],
  },
} as const satisfies Record<string, ShaderInfo>
