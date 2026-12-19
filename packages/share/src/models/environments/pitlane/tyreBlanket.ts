import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'

import models from './models'
import { propDefinition } from '../../share/definition'

/** Tyre blanket — the cover that goes over a warm tyre. */
export function tyreBlanketGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.8)
  for (let i = 0; i < 4; i++) {
    k.cyl(0.36, 0.3, 12, {
      x: (i - 1.5) * 0.34,
      y: 0.37,
      z: 0.02 * i,
      rx: Math.PI / 2,
      rz: 0.05 * (i % 2 ? 1 : -1),
      colour: i % 2 ? 0x2b2d31 : 0x232529,
    })
    k.cyl(0.365, 0.1, 12, {
      x: (i - 1.5) * 0.34,
      y: 0.37,
      z: 0.02 * i,
      rx: Math.PI / 2,
      rz: 0.05 * (i % 2 ? 1 : -1),
      colour: 0xd8dbdf,
      mask: 1,
    })
  }
  k.box(1.62, 0.07, 0.42, { y: 0.045, colour: 0x8d9298 }) // the rack
  return k.build()
}

export function pitBlanketMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.02,
    envMapIntensity: 0.6,
  })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aBlanket;\nattribute float aMask;',
      )
      .replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nvColor.xyz *= mix( vec3( 1.0 ), aBlanket, aMask );',
      )
  }
  m.customProgramCacheKey = () => 'apex-pit-blanket'
  return m
}

/** Tyre blanket — the cover that goes over a warm tyre. */
export const tyreBlanket = propDefinition(models.tyreBlanket, {
  geometryKey: 'env/tyreblanket',
  materialKey: 'env/pitblanket',
  build: tyreBlanketGeometry,
  surface: pitBlanketMaterial,
})
