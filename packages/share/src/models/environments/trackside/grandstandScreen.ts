import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { defineProp } from '../../defineModel'

export function grandstandScreenGeometry(): THREE.BufferGeometry {
  const steel = 0x747e87
  const frame = 0x9ba1a7
  const trim = 0x343c44

  const kit = new Kit(0.5)
    .box(13.4, 8.2, 0.7, { y: 4.1, colour: 0x22262b })
    // The game mounts its 12.6 × 7.6 video plane at z = 0.38.
    .box(12.72, 7.72, 0.04, { y: 4.1, z: 0.35, colour: 0x14191e })
    .box(14.2, 0.5, 1.0, { y: 8.6, colour: frame })
    .box(14.2, 0.5, 1.0, { y: -0.2, colour: frame })
    .box(9.6, 0.5, 0.5, { y: -5.0, z: 0.1, colour: steel })
    .box(9.6, 0.34, 0.52, { y: -0.85, z: 0.1, colour: steel })
    .box(9.3, 0.26, 0.24, { y: -2.93, z: -0.12, colour: steel, rz: 0.46 })
    .box(9.3, 0.26, 0.24, { y: -2.93, z: 0.12, colour: steel, rz: -0.46 })

  for (const side of [-1, 1]) {
    const x = side * 4.6
    kit
      .box(0.42, 8.35, 0.9, { x: side * 6.83, y: 4.2, colour: trim })
      .box(0.15, 7.8, 0.08, { x: side * 6.83, y: 4.2, z: 0.46, colour: frame })
      // End the post inside the foot so their bottom faces never overlap.
      .box(0.9, 6.3, 0.9, { x, y: -3.15, z: 0.1, colour: steel })
      .box(1.45, 0.22, 1.35, { x, y: -6.29, z: 0.1, colour: trim })
      .box(1.22, 0.42, 1.12, { x, y: -0.42, z: 0.1, colour: trim })
  }

  // Rear service panels have recessed seams and raised cooling louvers.
  for (const x of [-4.3, 0, 4.3]) {
    for (const y of [2.15, 6.05]) {
      kit.box(4.16, 3.78, 0.18, { x, y, z: -0.38, colour: trim })
      kit.box(2.74, 1.1, 0.1, { x, y, z: -0.49, colour: 0x1a2026 })
      for (const offset of [-0.36, -0.12, 0.12, 0.36]) {
        kit.box(2.54, 0.09, 0.1, { x, y: y + offset, z: -0.55, colour: steel })
      }
    }
  }

  return kit.build()
}

export function grandstandScreenMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.1,
    envMapIntensity: 0.6,
  })
}

/** Grandstand big screen — the frame and legs that carry the video panel. */
export const grandstandScreen = defineProp(models.grandstandScreen, {
  geometryKey: 'env/bigscreen',
  materialKey: 'env/bigscreenMat',
  build: grandstandScreenGeometry,
  surface: grandstandScreenMaterial,
})
