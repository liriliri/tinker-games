import * as T from 'three'
import { fish, type Species } from '../models/fish/fish'
import { gardens } from '../models/reef/garden'
import { shoal } from '../models/reef/shoal'

export interface Preview {
  name: string
  group: string
  create(): {
    root: T.Object3D
    update(time: number, dt: number): void
  }
}

const names: Record<Species, string> = {
  tetra: 'Tetra',
  butterfly: 'Butterflyfish',
  puffer: 'Pufferfish',
  lion: 'Lionfish',
  sword: 'Swordfish',
  shark: 'Shark',
}

function specimen(kind: Species): Preview {
  return {
    name: names[kind],
    group: 'Fish',
    create() {
      const model = fish(undefined, kind)
      return {
        root: model.body,
        update: (time, dt) => model.swim(time, false, dt),
      }
    },
  }
}

export const models: Preview[] = [
  ...(Object.keys(names) as Species[]).map(specimen),
  {
    name: 'Reef Garden',
    group: 'Reef',
    create() {
      const root = new T.Scene()
      const sway = gardens(root)
      return { root, update: (time) => sway(time, 6, 0, 0) }
    },
  },
  {
    name: 'Fish School',
    group: 'Reef',
    create() {
      const root = new T.Scene()
      const swim = shoal(root, 1)
      return {
        root,
        update(time) {
          swim(time, 6, 0, 0)
          // Keep the school in frame while individual fish move.
          root.children[0].position.set(0, 0, 0)
        },
      }
    },
  },
]
