import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'
import { GARAGE, GARAGE_INTERIOR_WIDTH } from './share/garage'

import models from './models'
import { propDefinition } from '../../share/definition'

/** Pit garage fitout — the equipment a team carries into the bay. */
export function garageFitoutGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.7)
  k.box(GARAGE_INTERIOR_WIDTH - 0.4, 0.16, 0.3, {
    y: GARAGE.openingHeight - 0.55,
    z: -2.6,
    colour: 0xaeb4ba,
  })
  k.box(GARAGE_INTERIOR_WIDTH - 0.4, 0.16, 0.3, {
    y: GARAGE.openingHeight - 0.55,
    z: -5.2,
    colour: 0xaeb4ba,
  })
  for (const sx of [-1, 1])
    k.box(0.16, 0.9, 0.16, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 - 0.6),
      y: GARAGE.openingHeight - 1.0,
      z: -3.9,
      colour: 0x9ba1a7,
    })
  // Strip lights: the only genuinely bright thing in the room, and what
  for (const z of [-1.9, -4.4, -6.9])
    k.box(GARAGE_INTERIOR_WIDTH - 2.2, 0.1, 0.26, {
      y: GARAGE.openingHeight - 0.16,
      z,
      colour: 0xffffff,
      mask: 1,
    })
  k.box(GARAGE_INTERIOR_WIDTH - 2.6, 0.1, 0.7, {
    y: 0.92,
    z: -GARAGE.bayDepth - 0.05,
    colour: 0xc2c8ce,
  })
  for (const sx of [-1, 0, 1])
    k.box(0.1, 0.9, 0.1, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 - 1.7),
      y: 0.45,
      z: -GARAGE.bayDepth + 0.15,
      colour: 0x8f959b,
    })
  k.box(1.05, 1.55, 0.62, {
    x: -GARAGE_INTERIOR_WIDTH / 2 + 0.9,
    y: 0.78,
    z: -5.9,
    colour: 0x5b626a,
  })
  k.box(1.05, 1.55, 0.62, {
    x: GARAGE_INTERIOR_WIDTH / 2 - 0.9,
    y: 0.78,
    z: -5.9,
    colour: 0x5b626a,
  })
  k.box(0.85, 0.95, 0.55, {
    x: GARAGE_INTERIOR_WIDTH / 2 - 1.1,
    y: 0.48,
    z: -2.3,
    colour: 0x6e757c,
  })
  for (let t = 0; t < 5; t++) {
    for (let u = 0; u < 4; u++) {
      k.cyl(0.35, 0.25, 10, {
        x: -GARAGE_INTERIOR_WIDTH / 2 + 0.55,
        y: 0.14 + u * 0.26,
        z: -2.2 - t * 0.78,
        colour: 0x4b4d50,
      })
    }
  }
  k.box(1.75, 0.42, 4.4, { y: 0.34, z: -4.2, colour: 0xbcc2c8 })
  k.box(1.05, 0.36, 2.2, { y: 0.68, z: -4.0, colour: 0xc8ced4 })
  k.box(1.55, 0.14, 0.7, { y: 0.24, z: -1.9, colour: 0xa8aeb4 })
  k.box(1.78, 0.09, 0.55, { y: 0.5, z: -4.2, colour: 0x8a9098 }) // seam over the sidepod
  for (const sx of [-1, 1]) {
    for (const z of [-2.9, -5.5])
      k.cyl(0.34, 0.34, 8, {
        x: sx * 0.78,
        y: 0.34,
        z,
        rz: Math.PI / 2,
        colour: 0x35383c,
      })
  }
  return k.build()
}

export function garageFitoutMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xf2f4f6,
    vertexColors: true,
    roughness: 0.8,
    metalness: 0.15,
    emissive: 0xffffff,
    emissiveIntensity: 1.0,
    envMapIntensity: 0.4,
  })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aMask;\nvarying float vApexLamp;',
      )
      .replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nvApexLamp = aMask;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vApexLamp;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `
            #include <emissivemap_fragment>
            totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.142, 0.135, 0.118 )
                                  * ( 1.0 + 3.0 * vApexLamp )
                                  + vec3( 0.0140, 0.0128, 0.0106 );`,
      )
  }
  m.customProgramCacheKey = () => 'apex-garage-fitout-fill'
  return m
}

/** Pit garage fitout — the equipment a team carries into the bay. */
export const garageFitout = propDefinition(models.garageFitout, {
  geometryKey: 'env/garageFitout',
  materialKey: 'env/garageFitout',
  build: garageFitoutGeometry,
  surface: garageFitoutMaterial,
})
