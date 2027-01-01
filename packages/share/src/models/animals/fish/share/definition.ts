import { Mesh, Object3D } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { createInstance, defineModel } from '../../../defineModel'
import type { ModelInfo } from '../../../types'
import { buildFishRig } from './rig'
import { shiftHue } from './scales'
import type { FishOptions, Profile } from './types'

/**
 * Public model definition for one fish species.
 *
 * The definition is self-contained: a single species can be imported on its
 * own without pulling in the rest of the family.
 */
export function fishDefinition(info: ModelInfo, profile: Profile) {
  const lengthDefault = 1
  const hueDefault = 0
  return defineModel({
    ...info,
    ready: Promise.resolve(),
    parameters: {
      length: {
        label: 'Length (m)',
        initial: lengthDefault,
        min: 0.1,
        max: 10,
        step: 0.1,
      },
      hue: { label: 'Hue (°)', initial: hueDefault, min: 0, max: 360, step: 1 },
    },
    create({
      origin = 'center',
      length = lengthDefault,
      hue = hueDefault,
    }: FishOptions = {}) {
      const { body, swim, face } = buildFishRig(profile)
      const colors =
        hue % 360
          ? new Map<MeshStandardNodeMaterial, MeshStandardNodeMaterial>()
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
          if (!(source instanceof MeshStandardNodeMaterial)) return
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
