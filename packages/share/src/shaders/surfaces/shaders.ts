import type { ShaderInfo } from '../types'

export default {
  turfGrade: {
    id: 'turf-grade',
    name: 'Turf Grade',
    category: 'surfaces',
    type: 'patch',
  },
  breakTiling: {
    id: 'break-tiling',
    name: 'Break Tiling',
    category: 'surfaces',
    type: 'patch',
  },
  slab: {
    id: 'slab',
    name: 'Concrete Slab',
    category: 'surfaces',
    type: 'shader',
  },
  snow: { id: 'snow', name: 'Snow', category: 'surfaces', type: 'shader' },
  wetConcrete: {
    id: 'wet-concrete',
    name: 'Wet Concrete',
    category: 'surfaces',
    type: 'shader',
  },
  woodTone: {
    id: 'wood-tone',
    name: 'Wood Tone',
    category: 'surfaces',
    type: 'patch',
  },
  canopy: {
    id: 'canopy',
    name: 'Tree Canopy',
    category: 'surfaces',
    type: 'shader',
  },
  drivingGuide: {
    id: 'driving-guide',
    name: 'Driving Guide',
    category: 'surfaces',
    type: 'patch',
    tags: ['track', 'chevron', 'racing'],
  },
} as const satisfies Record<string, ShaderInfo>
