import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { clamp } from '../../../lib/math'

const _col = new THREE.Color()

import models from './models'
import { propDefinition } from '../../../lib/models/definition'

export function tecProBlockGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.5)
  const grime = (y: number): number => 0.6 + 0.4 * clamp((y - 0.1) / 0.55, 0, 1)
  for (const y of [0.32, 0.88]) {
    k.cyl(0.3, 1.02, 12, { y, rz: Math.PI / 2, colour: 0xffffff, mask: 1 })
    k.cyl(0.302, 0.34, 12, {
      y: y - 0.13,
      rz: Math.PI / 2,
      colour: _col.setScalar(grime(y - 0.13)).getHex(),
      mask: 1,
    })
  }
  for (const y of [0.32, 0.88]) {
    k.cyl(0.305, 0.16, 12, {
      x: 0.44,
      y,
      rz: Math.PI / 2,
      colour: 0xb8bab8,
    })
  }
  k.box(1.06, 0.075, 0.68, { y: 1.2, colour: 0xd6d8da })
  k.box(1.06, 0.055, 0.3, { y: 1.185, colour: 0x2a2d31 })
  k.box(1.06, 0.11, 0.64, { y: 0.6, colour: 0x2a2d31 })
  k.box(0.1, 0.3, 0.72, { x: -0.53, y: 0.6, colour: 0x9ba1a7 })
  k.box(0.1, 0.3, 0.72, { x: 0.53, y: 0.6, colour: 0x9ba1a7 })
  return k.build()
}

export function tecProMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.0,
    envMapIntensity: 0.7,
  })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aTec;\nattribute float aMask;',
      )
      .replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nvColor.xyz *= mix( vec3( 1.0 ), aTec, aMask );',
      )
  }
  m.customProgramCacheKey = () => 'apex-tecpro-mask'
  return m
}

/** TecPro impact block — the red/blue interlocking barrier element. */
export const tecProBlock = propDefinition(models.tecProBlock, {
  geometryKey: 'env/tecpro',
  materialKey: 'env/tecproMat',
  build: tecProBlockGeometry,
  surface: tecProMaterial,
  tint: { attribute: 'aTec', colour: 0xba3f42 },
})
