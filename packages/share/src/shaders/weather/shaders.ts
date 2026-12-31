import type { ShaderInfo } from '../types'

export default {
  rainStreaks: {
    id: 'rain-streaks',
    name: 'Rain Streaks',
    category: 'weather',
    type: 'shader',
    tags: ['rain', 'weather', 'streaks'],
  },
  bodySplashes: {
    id: 'body-splashes',
    name: 'Body Splashes',
    category: 'weather',
    type: 'shader',
    tags: ['rain', 'weather', 'splash', 'car'],
  },
  rainLights: {
    id: 'rain-lights',
    name: 'Rain Lights',
    category: 'weather',
    type: 'shader',
    tags: ['rain', 'weather', 'halo', 'lights'],
  },
  tyreSpray: {
    id: 'tyre-spray',
    name: 'Tyre Spray',
    category: 'weather',
    type: 'shader',
    tags: ['rain', 'weather', 'spray', 'tyre'],
  },
  bodyRain: {
    id: 'body-rain',
    name: 'Body Rain',
    category: 'weather',
    type: 'patch',
    tags: ['rain', 'weather', 'wet', 'car'],
  },
} as const satisfies Record<string, ShaderInfo>
