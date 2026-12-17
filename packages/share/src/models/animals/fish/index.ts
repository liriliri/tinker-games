import { Mesh, Object3D } from 'three'
import { createInstance, defineModel } from '../../defineModel'
import { buildFishRig } from './fish'
import type { Species } from './profiles'
import models from './models'
import { fishTexturesReady } from './scales'

export type FishOptions =
  { origin?: 'center'; length?: number } | { origin: 'native'; length?: never }

function specimen(key: keyof typeof models, kind: Species) {
  return defineModel({
    ...models[key],
    ready: fishTexturesReady,
    create({ origin = 'center', length = 1 }: FishOptions = {}) {
      const { body, swim, face } = buildFishRig(kind)
      const lips = body.getObjectByName('lips') as Mesh
      const mouth = new Object3D()
      mouth.name = 'mouth'
      lips.geometry.computeBoundingBox()
      lips.geometry.boundingBox!.getCenter(mouth.position)
      lips.add(mouth)
      body.rotation.y = -Math.PI / 2
      const motion = { intro: false, dx: 0, dy: 0, strokeRate: 1 }
      const instance = createInstance(body, {
        origin,
        length,
        anchors: {
          mouth,
          tail: body.getObjectByName('tail')!,
          leftEye: body.getObjectByName('leftEye')!,
          rightEye: body.getObjectByName('rightEye')!,
        },
        animation: {
          name: 'swim',
          sample: (time, dt) => swim(time, dt, motion),
        },
        owned: (mesh) => (mesh.name === 'cornea' ? [mesh.material] : []),
      })
      return { ...instance, motion, face }
    },
  })
}

export const tetra = specimen('tetra', 'tetra')
export const butterflyfish = specimen('butterflyfish', 'butterfly')
export const pufferfish = specimen('pufferfish', 'puffer')
export const lionfish = specimen('lionfish', 'lion')
export const swordfish = specimen('swordfish', 'sword')
export const shark = specimen('shark', 'shark')
