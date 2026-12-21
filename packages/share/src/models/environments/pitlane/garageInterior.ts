import { assets } from '../../share/assets'
import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'
import { garageInterior as garageInteriorSheet } from '../../../textures/scenic/garageInterior'
import { GARAGE, GARAGE_INTERIOR_WIDTH } from './share/garage'

import models from './models'
import { propDefinition } from '../../share/definition'

/** Pit garage interior — the lit working bay. */
export function garageInteriorGeometry(): THREE.BufferGeometry {
  const k = new Kit(1)
  const zc = -(GARAGE.bayDepth / 2 + 0.55)
  const H: [number, number] = [0.5, 0.5]
  k.box(GARAGE_INTERIOR_WIDTH, 0.16, GARAGE.bayDepth, {
    y: 0.08,
    z: zc,
    uv: H,
    uvo: [0, 0],
  }) // floor
  k.box(GARAGE_INTERIOR_WIDTH, 0.3, GARAGE.bayDepth, {
    y: GARAGE.openingHeight + 0.15,
    z: zc,
    uv: H,
    uvo: [0.5, 0],
  }) // ceiling
  k.box(GARAGE_INTERIOR_WIDTH, GARAGE.openingHeight, 0.34, {
    y: GARAGE.openingHeight / 2,
    z: -(GARAGE.bayDepth + 0.55),
    uv: H,
    uvo: [0, 0.5],
  })
  for (const sx of [-1, 1]) {
    k.box(0.3, GARAGE.openingHeight, GARAGE.bayDepth, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 + 0.15),
      y: GARAGE.openingHeight / 2,
      z: zc,
      uv: H,
      uvo: [0.5, 0.5],
    })
  }
  return k.build()
}

export function garageInteriorMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: assets.texture('env/garageInteriorSheet', garageInteriorSheet.create),
    emissive: 0xffffff,
    emissiveIntensity: 1.0,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.5,
  })
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
            #include <emissivemap_fragment>
            totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.142, 0.135, 0.118 )
                                  + vec3( 0.0140, 0.0128, 0.0106 );`,
    )
  }
  m.customProgramCacheKey = () => 'apex-garage-interior-fill'
  return m
}

/** Pit garage interior — the lit working bay. */
export const garageInterior = propDefinition(models.garageInterior, {
  geometryKey: 'env/garageInterior',
  materialKey: 'env/garageInteriorMat',
  build: garageInteriorGeometry,
  surface: garageInteriorMaterial,
})
