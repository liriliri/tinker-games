import type { TextureInfo } from '../types'

export default {
  crowd: {
    id: 'crowd',
    name: 'Crowd Atlas',
    category: 'sprites',
    type: 'sprite',
    ownership: 'shared',
  },
} as const satisfies Record<string, TextureInfo>
