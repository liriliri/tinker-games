import type { ModelInfo } from '../../types'

const tank = (id: string, name: string) => ({
  id,
  name,
  category: 'Vehicles',
  group: 'Tanks',
  tags: ['military', 'tracked'],
  preview: { yaw: Math.PI / 3, elevation: 0.29 },
})
export default {
  m48a5: tank('m48a5', 'M48A5 Patton'),
  m46: tank('m46', 'M46 Patton'),
  m1a1: tank('m1a1', 'M1A1 Abrams HC'),
  challenger2: tank('challenger-2', 'Challenger 2'),
} satisfies Record<string, ModelInfo>
