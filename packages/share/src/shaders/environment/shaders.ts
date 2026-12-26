import type { ShaderInfo } from '../types'

export default {
  wavingFlag: {
    id: 'waving-flag',
    name: 'Waving Flag',
    category: 'environment',
    type: 'shader',
  },
  spectators: {
    id: 'spectators',
    name: 'Spectators',
    category: 'environment',
    type: 'shader',
  },
  sky: { id: 'sky', name: 'Sky', category: 'environment', type: 'shader' },
  mountainRing: {
    id: 'mountain-ring',
    name: 'Mountain Ring',
    category: 'environment',
    type: 'shader',
    tags: ['mountain', 'ridge', 'horizon', 'ring'],
  },
  volumetricClouds: {
    id: 'volumetric-clouds',
    name: 'Volumetric Clouds',
    category: 'environment',
    type: 'shader',
    tags: ['sky', 'weather', 'perlin-worley'],
  },
  canopy: {
    id: 'canopy',
    name: 'Tree Canopy',
    category: 'environment',
    type: 'patch',
  },
} as const satisfies Record<string, ShaderInfo>
