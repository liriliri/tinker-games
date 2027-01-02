import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

const wall = 0xc8ccd0
const concrete = 0xadb4b8
const graphite = 0x424d56
const blue = 0x35798c

interface RestroomOptions {
  detail?: 'high' | 'low'
}

export const publicRestroom = defineProp<RestroomOptions>(models.publicRestroom, {
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  geometryKey: ({ detail = 'high' }) => 'env/publicRestroom/' + detail,
  materialKey: 'env/publicRestroom',
  build({ detail = 'high' }: RestroomOptions = {}) {
    const high = detail === 'high'
    const kit = new Kit()
    kit.box(7.3, 0.12, 4.55, { y: 0.06, z: 0.23, colour: concrete })
    kit.box(7, 2.92, 3.18, { y: 1.58, z: -0.46, colour: wall })
    kit.box(7.28, 0.25, 4.21, { y: 3.135, z: -0.04, colour: graphite })
    if (high) {
      kit.box(7.32, 0.075, 4.25, { y: 3.282, z: -0.04, colour: 0x69747d })
    }
    kit.box(0.2, 2.73, 0.95, { y: 1.485, z: 1.58, colour: concrete })
    for (const side of [-1, 1]) {
      const x = side * 1.86
      kit.box(1.65, 2.34, 0.12, { x, y: 1.29, z: 1.14, colour: graphite })
      kit.box(1.47, 2.2, 0.08, { x, y: 1.22, z: 1.212, colour: blue })
      kit.box(0.42, 0.35, 0.035, { x, y: 2.755, z: 1.15, colour: blue })
      const end = side * 3.5
      kit.box(0.075, 0.47, 1.78, {
        x: end,
        y: 2.53,
        z: -0.54,
        colour: graphite,
      })
      if (high) {
        kit.box(0.32, 0.045, 0.09, {
          x: x - side * 0.51,
          y: 1.15,
          z: 1.28,
          colour: 0xc3c9cd,
        })
        // A simple, raised restroom pictogram remains legible without a texture.
        kit.cyl(0.044, 0.022, 12, {
          x,
          y: 2.84,
          z: 1.178,
          rx: Math.PI / 2,
          colour: 0xeff3f4,
        })
        kit.box(side < 0 ? 0.084 : 0.135, 0.105, 0.02, {
          x,
          y: 2.743,
          z: 1.18,
          colour: 0xeff3f4,
        })
        for (const leg of [-0.027, 0.027]) {
          kit.box(0.032, 0.075, 0.018, {
            x: x + leg,
            y: 2.655,
            z: 1.18,
            colour: 0xeff3f4,
          })
        }
        for (const pane of [-0.56, 0, 0.56]) {
          kit.box(0.037, 0.365, 0.5, {
            x: end + side * 0.044,
            y: 2.53,
            z: -0.54 + pane,
            colour: 0x8cabb2,
          })
        }
      } else {
        kit.box(0.037, 0.365, 1.62, {
          x: end + side * 0.044,
          y: 2.53,
          z: -0.54,
          colour: 0x8cabb2,
        })
      }
    }
    return kit.build()
  },
  surface: () =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }),
})
