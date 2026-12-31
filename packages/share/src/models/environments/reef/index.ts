import { Group, type Mesh } from 'three'
import { createInstance, defineModel } from '../../defineModel'
import { gardens } from './garden'
import { shoal } from './shoal'
import models from './models'

interface ReefView {
  width: number
  x: number
  y: number
}

const owned = (mesh: Mesh) => [mesh.geometry, mesh.material]

export const reefGarden = defineModel({
  ...models.reefGarden,
  create({
    view,
    createSeaweed,
  }: { view?: ReefView; createSeaweed?: Parameters<typeof gardens>[1] } = {}) {
    const content = new Group()
    const sway = gardens(content, createSeaweed)
    return createInstance(content, {
      origin: view ? 'native' : 'ground',
      owned,
      animation: {
        name: 'sway',
        sample: (time) =>
          sway(time, view?.width ?? 6, view?.x ?? 0, view?.y ?? 0),
      },
    })
  },
})

export const fishSchool = defineModel({
  ...models.fishSchool,
  parameters: {
    direction: {
      label: 'Direction',
      initial: 'Forward',
      choices: { Forward: 1, Reverse: -1 },
    },
  },
  create({
    view,
    direction = 1,
  }: { view?: ReefView; direction?: 1 | -1 } = {}) {
    const content = new Group()
    const swim = shoal(content, direction)
    if (!view) content.rotation.y = (-direction * Math.PI) / 2
    return createInstance(content, {
      origin: view ? 'native' : 'center',
      owned,
      animation: {
        name: 'swim',
        sample(time) {
          swim(time, view?.width ?? 6, view?.x ?? 0, view?.y ?? 0)
          if (!view) content.children[0].position.set(0, 0, 0)
        },
      },
    })
  },
})
