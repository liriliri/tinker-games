import * as THREE from 'three'

import models from './models'
import { propDefinition } from '../../share/definition'

export function startLightGeometry(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(0.26, 12, 8)
}

export function startLightMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.25,
    metalness: 0.1,
    emissive: new THREE.Color(0xff1a06),
    emissiveIntensity: 3.6,
  })
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\t#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor.rgb;\n\t#endif',
    )
  }
  m.customProgramCacheKey = () => 'apex-startlight-emissive'
  return m
}

/** Start light — one of the five red lamps on the gantry. */
export const startLight = propDefinition(models.startLight, {
  geometryKey: 'env/startlight',
  materialKey: 'env/startlight',
  build: startLightGeometry,
  surface: startLightMaterial,
})
