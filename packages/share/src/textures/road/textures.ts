import type { TextureInfo } from '../types'

export default {
  asphaltDetail: {
    id: 'asphalt-detail',
    name: 'Asphalt Detail',
    category: 'road',
    type: 'mask',
    ownership: 'owned',
  },
  asphalt: {
    id: 'asphalt',
    name: 'Asphalt',
    category: 'road',
    type: 'surface',
    ownership: 'shared',
    preview: { size: 512 },
  },
  cobblestone: {
    id: 'cobblestone',
    name: 'Cobblestone',
    category: 'road',
    type: 'photo',
    ownership: 'owned',
    preview: { normalScale: 1.2, tiles: 2 },
  },
  concrete: {
    id: 'concrete',
    name: 'Concrete',
    category: 'road',
    type: 'surface',
    ownership: 'shared',
  },
  kerbStripe: {
    id: 'kerb-stripe',
    name: 'Kerb Stripe',
    category: 'road',
    type: 'surface',
    ownership: 'shared',
  },
  paintedLine: {
    id: 'painted-line',
    name: 'Painted Line',
    category: 'road',
    type: 'surface',
    ownership: 'shared',
    preview: { size: 512 },
  },
} as const satisfies Record<string, TextureInfo>
