import * as THREE from 'three'
import {
  treeMass,
  type TreeMassOptions,
} from 'tinker-share/textures/terrain/treeMass'
import { assets } from 'tinker-share/lib/models/assets'
import type { AerialPerspectiveOptions } from './common'
export function treeMassTexture(key: string, o: TreeMassOptions) {
  return assets.texture(key, () => treeMass.create({ ...o, key }))
}
/**
 * `scene.fog` is tuned for an 8 km skyline and hazes 1 km woodland cards too
 * little, inverting depth order; vegetation therefore adds depth-monotone
 * haze, `max()`-ed against scene fog and coloured from the sky's zenith/horizon
 * probe. It rides on top of `sky.js`'s chunk, which owns that probe.
 */
const AP_K = 6.0e-4
export function aerialPerspective<T extends THREE.Material>(
  mat: T,
  { k = AP_K, max = 0.46, desat = 0.42, key }: AerialPerspectiveOptions,
): T {
  const prev = mat.onBeforeCompile
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `
#include <fog_fragment>
#ifdef USE_FOG
  {
    vec3 apRay = vFogWorldPos - cameraPosition;
    float apD = max( length( apRay ), 1e-4 );
    float apT = apD * ${k.toExponential(4)};
    float ap = ( 1.0 - exp( - apT * apT ) ) * ${max.toFixed(4)};
    float apUp = clamp( ( apRay.y / apD ) * 1.8 + 0.12, 0.0, 1.0 );
    vec3 apHaze = mix( apexAerialHorizon, apexAerialZenith, apUp );
    float apL = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( apL ), ap * ${desat.toFixed(4)} );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, apHaze, ap );
  }
#endif
`,
    )
  }
  mat.customProgramCacheKey = () => `apex-ap-${key}`
  return mat
}
