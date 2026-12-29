import type { ModelInfo } from '../../types'

const barrierView = { yaw: -0.3, elevation: 0.16 }

const trackside = {
  category: 'Environments',
  group: 'Trackside',
  tags: ['racing', 'circuit'],
}

export default {
  parkingLot: {
    ...trackside,
    id: 'parking-lot',
    name: 'Parking Lot',
    preview: { yaw: -0.55, elevation: 0.55 },
  },
  armcoPost: {
    ...trackside,
    id: 'armco-post',
    name: 'Armco Post',
    preview: barrierView,
  },
  armcoGate: {
    ...trackside,
    id: 'armco-gate',
    name: 'Armco Gate Post',
    preview: barrierView,
  },
  debrisFencePost: {
    ...trackside,
    id: 'debris-fence-post',
    name: 'Debris Fence Post',
    preview: barrierView,
  },
  concreteWall: {
    ...trackside,
    id: 'concrete-wall',
    name: 'Concrete Wall',
    preview: barrierView,
  },
  tecProBlock: {
    ...trackside,
    id: 'tecpro-block',
    name: 'TecPro Block',
    preview: { yaw: -0.55, elevation: 0.28 },
  },
  tyreStack: { ...trackside, id: 'tyre-stack', name: 'Tyre Stack' },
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
} satisfies Record<string, ModelInfo>
