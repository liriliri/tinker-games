import type { TextureInfo } from '../types'

export default {
  debris: {
    id: 'debris',
    name: 'Debris',
    category: 'sprites',
    type: 'sprite',
    ownership: 'owned',
  },
  smokePuff: {
    id: 'smoke-puff',
    name: 'Smoke Puffs',
    category: 'sprites',
    type: 'sprite',
    ownership: 'owned',
  },
  crowd: {
    id: 'crowd',
    name: 'Crowd Atlas',
    category: 'sprites',
    type: 'sprite',
    ownership: 'shared',
  },
  treeMass: {
    id: 'tree-mass',
    name: 'Woodland',
    category: 'sprites',
    type: 'sprite',
    ownership: 'owned',
  },
} as const satisfies Record<string, TextureInfo>
