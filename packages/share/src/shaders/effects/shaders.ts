import type { ShaderInfo } from '../types'

export default {
  explosion: {
    id: 'explosion',
    name: 'Explosion',
    category: 'effects',
    type: 'shader',
  },
  particle: {
    id: 'particle',
    name: 'Particle',
    category: 'effects',
    type: 'shader',
    tags: ['smoke', 'dust', 'sparks', 'debris'],
  },
  glow: {
    id: 'glow',
    name: 'Glow Sprite',
    category: 'effects',
    type: 'shader',
    tags: ['particle', 'bloom', 'flare'],
  },
  smokeRibbon: {
    id: 'smoke-ribbon',
    name: 'Smoke Ribbon',
    category: 'effects',
    type: 'shader',
    tags: ['smoke', 'trail', 'tyre'],
  },
} as const satisfies Record<string, ShaderInfo>
