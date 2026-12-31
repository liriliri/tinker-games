import * as THREE from 'three'
import { composeShader } from '../../lib/shaders/composeShader'
import atmosphereGLSL from './atmosphericSky/atmosphere.glsl?raw'
import noiseGLSL from './atmosphericSky/noise.glsl?raw'
import SKY_VERT from './atmosphericSky/sky.vert?raw'
import skyFragmentTemplate from './atmosphericSky/fragment.frag?raw'
import { cloudFieldGLSL } from './cloudField'

// -- GLSL --

export const detailedSkyDefines = {
  ATMO_STEPS: 24,
  ATMO_LIGHT_STEPS: 8,
  CLOUD_STEPS: 216,
  CLOUD_FINE_DETAIL: 1,
  CLOUD_LIGHT_STEPS: 12,
  CLOUD_DS_FRAC: '0.016',
  CLOUD_LOD_RATE: '0.000072',
  CLOUD_RANGE: '116000.0',
  CLOUD_SKIP_MAX: '2.2',
} as const

export const atmosphericSkyFragment = composeShader(skyFragmentTemplate, {
  ATMOSPHERE_GLSL: atmosphereGLSL,
  NOISE_GLSL: noiseGLSL,
  CLOUD_FIELD_GLSL: cloudFieldGLSL,
})

export function createSkyMaterials(
  uniforms: THREE.ShaderMaterialParameters['uniforms'],
) {
  const materialOptions = {
    uniforms: uniforms,
    vertexShader: SKY_VERT,
    fragmentShader: atmosphericSkyFragment,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  }
  const material = new THREE.ShaderMaterial({
    ...materialOptions,
    // CLOUD_DS_FRAC must stay below the vertical noise wavelength to avoid slabs.
    defines: {
      ATMO_STEPS: 16,
      ATMO_LIGHT_STEPS: 5,
      CLOUD_STEPS: 128,
      CLOUD_LIGHT_STEPS: 6,
      // CLOUD_RANGE covers a full grazing chord; CLOUD_SKIP_MAX caps empty-space strides.
      CLOUD_DS_FRAC: '0.045',
      CLOUD_LOD_RATE: '0.000111',
      CLOUD_RANGE: '116000.0',
      CLOUD_SKIP_MAX: '2.6',
    },
    // Vertex depth is 1, so the depth test skips covered pixels before the raymarch.
    depthTest: true,
    toneMapped: true,
  })

  // Low-step PMREM twin sharing the same uniform objects.
  const envMaterial = new THREE.ShaderMaterial({
    ...materialOptions,
    defines: {
      ATMO_STEPS: 10,
      ATMO_LIGHT_STEPS: 3,
      CLOUD_STEPS: 26,
      CLOUD_LIGHT_STEPS: 2,
      CLOUD_DS_FRAC: '0.34',
      CLOUD_LOD_RATE: '0.000200',
      CLOUD_RANGE: '40000.0',
      CLOUD_SKIP_MAX: '4.0',
    },
    depthTest: false,
    toneMapped: false,
  })
  return { material, envMaterial }
}
