import type { TextureInfo } from '../types'

export default {
  treeCrown: {
    id: 'tree-crown',
    name: 'Tree Crowns',
    category: 'sprites',
    type: 'sprite',
    ownership: 'owned',
  },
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
} as const satisfies Record<string, TextureInfo>
