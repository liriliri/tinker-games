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
  forestPanorama: {
    id: 'forest-panorama',
    name: 'Forest Panorama',
    category: 'environment',
    type: 'shader',
    tags: ['woodland', 'trees', 'horizon', 'ring'],
  },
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
} as const satisfies Record<string, ShaderInfo>
