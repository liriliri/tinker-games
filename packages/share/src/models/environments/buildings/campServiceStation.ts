import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

const concrete = 0xb4b6af
const green = 0x526d5e
const dark = 0x404c46
const timber = 0xb58c66
const metal = 0x9ba7a7

interface StationOptions {
  detail?: 'high' | 'low'
}

export const campServiceStation = defineProp<StationOptions>(
  models.campServiceStation,
  {
    parameters: {
      detail: {
        label: 'Detail',
        initial: 'High',
        choices: { High: 'high', Low: 'low' },
      },
    },
    geometryKey: ({ detail = 'high' }) => 'env/campServiceStation/' + detail,
    materialKey: 'env/campServiceStation',
    build({ detail = 'high' }: StationOptions = {}) {
      const high = detail === 'high'
      const kit = new Kit()
      kit.box(8.94, 0.14, 5.7, { y: 0.07, z: 0.34, colour: concrete })
      kit.box(8.4, 2.88, 3.95, { y: 1.58, z: -0.5, colour: green })

      // The long canopy slopes towards its front gutter.
      kit.box(8.82, 0.21, 5.73, { y: 3.17, z: 0.2, rx: 0.042, colour: dark })
      kit.box(8.88, 0.16, 0.14, { y: 3.002, z: 3.08, colour: metal })
      for (const x of [-4.03, 0.49, 4.03]) {
        kit.box(0.175, 2.91, 0.175, { x, y: 1.595, z: 2.74, colour: timber })
      }
      if (high) {
        for (let i = -9; i <= 9; i++) {
          kit.box(0.036, 0.037, 5.62, {
            x: i * 0.44,
            y: 3.279,
            z: 0.195,
            rx: 0.042,
            colour: 0x55635c,
          })
        }
      }

      // Check-in window and sheltered counter.
      kit.box(4.03, 1.41, 0.14, { x: -1.8, y: 1.9, z: 1.48, colour: dark })
      if (high) {
        for (const offset of [-1.3, 0, 1.3]) {
          kit.box(1.23, 1.24, 0.068, {
            x: -1.8 + offset,
            y: 1.9,
            z: 1.56,
            colour: 0x546972,
          })
        }
      } else {
        kit.box(3.83, 1.24, 0.068, {
          x: -1.8,
          y: 1.9,
          z: 1.56,
          colour: 0x546972,
        })
      }
      kit.box(4.2, 0.11, 0.52, { x: -1.8, y: 1.16, z: 1.66, colour: timber })
      kit.box(1.44, 0.41, 0.08, { x: -1.8, y: 2.82, z: 1.51, colour: timber })
      if (high) {
        kit.cyl(0.036, 0.022, 12, {
          x: -1.8,
          y: 2.931,
          z: 1.56,
          rx: Math.PI / 2,
          colour: dark,
        })
        kit.box(0.064, 0.12, 0.025, { x: -1.8, y: 2.821, z: 1.56, colour: dark })

        // Open supply rack beside the staffed window.
        for (const x of [1.33, 3.45]) {
          kit.box(0.085, 1.86, 0.66, { x, y: 1.07, z: 1.86, colour: dark })
        }
        for (const y of [0.43, 0.98, 1.57, 1.99]) {
          kit.box(2.02, 0.075, 0.66, { x: 2.39, y, z: 1.86, colour: timber })
        }
        for (const [x, y, colour] of [
          [1.78, 0.61, 0x9a7751],
          [2.78, 0.61, 0x8d805d],
          [2.02, 1.16, 0x878f80],
        ] as const) {
          kit.box(0.64, 0.28, 0.38, { x, y, z: 1.86, colour })
          kit.box(0.16, 0.059, 0.022, { x, y: y + 0.04, z: 2.056, colour: dark })
        }
      }
      kit.box(0.08, 2.17, 1.02, { x: 4.21, y: 1.225, z: -0.95, colour: dark })
      kit.box(0.04, 2.03, 0.89, {
        x: 4.253,
        y: 1.155,
        z: -0.95,
        colour: 0x88998a,
      })
      if (high) {
        kit.box(0.06, 0.04, 0.13, { x: 4.286, y: 1.13, z: -0.66, colour: metal })
      }
      return kit.build()
    },
    surface: () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.79 }),
  },
)
