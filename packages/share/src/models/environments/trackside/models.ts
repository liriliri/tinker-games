import type { ModelInfo } from '../../types'

const trackside = {
  category: 'Environments',
  group: 'Trackside',
  tags: ['racing', 'circuit'],
}

export default {
  armcoPost: { ...trackside, id: 'armco-post', name: 'Armco Post' },
  armcoGate: { ...trackside, id: 'armco-gate', name: 'Armco Gate Post' },
  debrisFencePost: {
    ...trackside,
    id: 'debris-fence-post',
    name: 'Debris Fence Post',
  },
  tecProBlock: { ...trackside, id: 'tecpro-block', name: 'TecPro Block' },
  tyreStack: { ...trackside, id: 'tyre-stack', name: 'Tyre Stack' },
  tyreBelt: { ...trackside, id: 'tyre-belt', name: 'Tyre Belt' },
  tyreBand: { ...trackside, id: 'tyre-band', name: 'Tyre Band' },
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
  startGantry: { ...trackside, id: 'start-gantry', name: 'Start Gantry' },
  startLightBar: {
    ...trackside,
    id: 'start-light-bar',
    name: 'Start Light Bar',
  },
  startLight: { ...trackside, id: 'start-light', name: 'Start Light' },
} satisfies Record<string, ModelInfo>
