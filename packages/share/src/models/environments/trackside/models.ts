import type { ModelInfo } from '../../types'

const trackside = {
  category: 'Environments',
  group: 'Trackside',
  tags: ['racing', 'circuit'],
}

export default {
  kerb: {
    ...trackside,
    id: 'kerb',
    name: 'Kerb',
    tags: [...trackside.tags, 'curb', 'sausage', 'astroturf'],
  },
  grandstandModule: {
    ...trackside,
    id: 'grandstand-module',
    name: 'Grandstand Module',
  },
  grandstandScreen: {
    ...trackside,
    id: 'grandstand-screen',
    name: 'Grandstand Screen',
  },
  startGantry: {
    ...trackside,
    id: 'start-gantry',
    name: 'Start Gantry',
    tags: [...trackside.tags, 'start light', 'light bar', 'traffic light'],
  },
  floodlight: {
    ...trackside,
    id: 'floodlight',
    name: 'Floodlight Tower',
    tags: [...trackside.tags, 'light', 'tower', 'night'],
  },
  sponsorBridge: {
    ...trackside,
    id: 'sponsor-bridge',
    name: 'Sponsor Bridge',
    tags: [...trackside.tags, 'bridge', 'gantry', 'banner'],
  },
  recoveryCrane: {
    ...trackside,
    id: 'recovery-crane',
    name: 'Recovery Crane',
    tags: [...trackside.tags, 'crane', 'marshal', 'recovery'],
  },
  pedestrianBridge: {
    ...trackside,
    id: 'pedestrian-bridge',
    name: 'Pedestrian Bridge',
    tags: [...trackside.tags, 'footbridge', 'stairs', 'spectator'],
  },
  ferrisWheel: {
    ...trackside,
    id: 'ferris-wheel',
    name: 'Ferris Wheel',
    tags: [...trackside.tags, 'landmark', 'observation wheel'],
  },
  signPost: { ...trackside, id: 'sign-post', name: 'Trackside Signpost' },
  marshalPost: { ...trackside, id: 'marshal-post', name: 'Marshal Post' },
  timingTower: { ...trackside, id: 'timing-tower', name: 'Timing Tower' },
  pylon: { ...trackside, id: 'camera-pylon', name: 'Camera Pylon' },
  marshalCabin: { ...trackside, id: 'marshal-cabin', name: 'Marshal Cabin' },
  marquee: { ...trackside, id: 'sponsor-marquee', name: 'Sponsor Marquee' },
} satisfies Record<string, ModelInfo>
