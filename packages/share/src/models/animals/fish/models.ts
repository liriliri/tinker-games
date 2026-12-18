import type { ModelInfo } from '../../types'

function specimen(id: string, name: string) {
  return {
    id,
    name,
    category: 'Animals',
    group: 'Fish',
    tags: ['underwater', 'aquatic'],
    preview: { yaw: Math.PI / 2 },
  }
}
export default {
  tetra: specimen('tetra', 'Tetra'),
  angelfish: specimen('angelfish', 'Angelfish'),
  butterflyfish: specimen('butterfly', 'Butterflyfish'),
  pufferfish: { ...specimen('puffer', 'Pufferfish'), preview: { yaw: 1.02 } },
  lionfish: {
    ...specimen('lion', 'Lionfish'),
    preview: { yaw: -0.89, elevation: 0.145 },
  },
  swordfish: specimen('sword', 'Swordfish'),
  shark: { ...specimen('shark', 'Shark'), preview: { yaw: -0.96 } },
} satisfies Record<string, ModelInfo>
