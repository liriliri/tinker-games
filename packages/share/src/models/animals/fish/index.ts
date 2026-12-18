import { Mesh, MeshStandardMaterial, Object3D } from 'three'
import { createInstance, defineModel } from '../../defineModel'
import { buildFishRig } from './shared/rig'
import type { Species } from './shared/profiles'
import { shiftHue } from './shared/scales'
import models from './models'

export type FishOptions = { /** Hue rotation in degrees. */ hue?: number } & (
  { origin?: 'center'; length?: number } | { origin: 'native'; length?: never }
)

function specimen(key: keyof typeof models, kind: Species) {
  return defineModel({
    ...models[key],
    ready: Promise.resolve(),
    create({ origin = 'center', length = 1, hue = 0 }: FishOptions = {}) {
      const { body, swim, face } = buildFishRig(kind)
      const colors =
        hue % 360
          ? new Map<MeshStandardMaterial, MeshStandardMaterial>()
          : undefined
      if (colors)
        body.traverse((part) => {
          if (
            !(part instanceof Mesh) ||
            part.name === 'cornea' ||
            part.name === 'lips'
          )
            return
          const source = part.material
          if (!(source instanceof MeshStandardMaterial)) return
          if (!colors.has(source)) colors.set(source, shiftHue(source, hue))
          part.material = colors.get(source)!
        })
      const lips = body.getObjectByName('lips') as Mesh
      const mouth = new Object3D()
      mouth.name = 'mouth'
      if (!lips.geometry.boundingBox) lips.geometry.computeBoundingBox()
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
        owned: (mesh) =>
          colors && mesh.name === 'spine' ? [...colors.values()] : [],
      })
      return { ...instance, motion, face }
    },
  })
}

export const tetra = specimen('tetra', 'tetra')
export const angelfish = specimen('angelfish', 'angelfish')
export const butterflyfish = specimen('butterflyfish', 'butterfly')
export const pufferfish = specimen('pufferfish', 'puffer')
export const lionfish = specimen('lionfish', 'lion')
export const swordfish = specimen('swordfish', 'sword')
export const shark = specimen('shark', 'shark')
