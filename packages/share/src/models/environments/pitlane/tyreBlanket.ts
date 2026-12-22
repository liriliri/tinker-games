import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'

export function tyreBlanketGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.8)
  const cover = new THREE.LatheGeometry(
    [
      [0, -0.15],
      [0.3, -0.15],
      [0.36, -0.095],
      [0.36, 0.095],
      [0.3, 0.15],
      [0, 0.15],
    ].map(([radius, height]) => new THREE.Vector2(radius, height)),
    12,
  )
  const band = new THREE.CylinderGeometry(0.365, 0.365, 0.1, 12, 1, true)
  const piping = new THREE.TorusGeometry(0.323, 0.009, 3, 12)
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.34
    const y = 0.37
    const z = 0.02 * i
    k.add(cover, {
      x,
      y,
      z,
      rz: Math.PI / 2,
      colour: i % 2 ? 0x2b2d31 : 0x232529,
    })
    k.add(band, {
      x,
      y,
      z,
      rz: Math.PI / 2,
      colour: 0xd8dbdf,
      mask: 1,
    })
    for (const side of [-1, 1]) {
      k.add(piping, {
        x: x + side * 0.13,
        y,
        z,
        ry: Math.PI / 2,
        colour: 0x47494e,
      })
      k.box(0.034, 0.031, 0.022, {
        x,
        y: y + 0.367,
        z: z + side * 0.044,
        colour: 0x191a1d,
      })
    }
    k.box(0.034, 0.016, 0.11, {
      x,
      y: y + 0.385,
      z,
      colour: 0x303238,
    })
  }
  cover.dispose()
  band.dispose()
  piping.dispose()
  for (const z of [-0.18, 0.18]) {
    k.box(1.62, 0.07, 0.055, { y: 0.045, z, colour: 0x8d9298 })
  }
  for (const x of [-0.76, 0.76]) {
    k.box(0.055, 0.045, 0.42, { x, y: 0.025, colour: 0x656a71 })
  }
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
