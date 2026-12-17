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
  butterflyfish: specimen('butterfly', 'Butterflyfish'),
  pufferfish: specimen('puffer', 'Pufferfish'),
  lionfish: specimen('lion', 'Lionfish'),
  swordfish: specimen('sword', 'Swordfish'),
  shark: specimen('shark', 'Shark'),
} satisfies Record<string, ModelInfo>
