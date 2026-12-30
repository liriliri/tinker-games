import type { ModelInfo } from '../../types'

const barrierView = { yaw: -0.3, elevation: 0.16 }

const barriers = {
  category: 'Environments',
  group: 'Barriers',
  tags: ['racing', 'circuit', 'safety'],
}

export default {
  armcoPost: {
    ...barriers,
    id: 'armco-post',
    name: 'Armco Post',
    preview: barrierView,
  },
  armcoGate: {
    ...barriers,
    id: 'armco-gate',
    name: 'Armco Gate Post',
    preview: barrierView,
  },
  debrisFencePost: {
    ...barriers,
    id: 'debris-fence-post',
    name: 'Debris Fence Post',
    preview: barrierView,
  },
  concreteWall: {
    ...barriers,
    id: 'concrete-wall',
    name: 'Concrete Wall',
    preview: barrierView,
  },
  tecProBlock: {
    ...barriers,
    id: 'tecpro-block',
    name: 'TecPro Block',
    preview: { yaw: -0.55, elevation: 0.28 },
  },
  tyreStack: { ...barriers, id: 'tyre-stack', name: 'Tyre Stack' },
} satisfies Record<string, ModelInfo>
