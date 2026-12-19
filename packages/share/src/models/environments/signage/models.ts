import type { ModelInfo } from '../../types'

const signage = {
  category: 'Environments',
  group: 'Signage',
  tags: ['racing', 'circuit'],
}

export default {
  signPost: { ...signage, id: 'sign-post', name: 'Trackside Signpost' },
  marshalPost: { ...signage, id: 'marshal-post', name: 'Marshal Post' },
  timingTower: { ...signage, id: 'timing-tower', name: 'Timing Tower' },
  pylon: { ...signage, id: 'camera-pylon', name: 'Camera Pylon' },
  marshalCabin: { ...signage, id: 'marshal-cabin', name: 'Marshal Cabin' },
  marquee: { ...signage, id: 'sponsor-marquee', name: 'Sponsor Marquee' },
  recoveryTruck: { ...signage, id: 'recovery-truck', name: 'Recovery Truck' },
  spareTyres: { ...signage, id: 'spare-tyres', name: 'Spare Tyres' },
} satisfies Record<string, ModelInfo>
