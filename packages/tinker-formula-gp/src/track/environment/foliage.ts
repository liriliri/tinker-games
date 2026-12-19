import * as THREE from 'three'
import {
  treeMass,
  type TreeMassOptions,
} from 'tinker-share/textures/terrain/treeMass'
import { assets } from 'tinker-share/models/share/assets'
import type { AerialPerspectiveOptions } from './common'
export function treeMassTexture(key: string, o: TreeMassOptions) {
  return assets.texture(key, () => treeMass.create({ ...o, key }))
}
/**
 * AERIAL PERSPECTIVE — the one function that owns distance haze on vegetation.
 *
 * `scene.fog` is tuned for an 8 km skyline and hazes a 1 km woodland card too
 * little, inverting depth ordering, so vegetation gets its own haze term: the
 * same constant for near, mid and far, monotone in depth, `max()`-ed against the
 * scene fog, and coloured from the sky's own zenith/horizon probe.
 *
 * It RIDES ON TOP OF `sky.js`'s chunk (composite 1-(1-skyHaze)(1-vegHaze)),
 * never replaces it. `sky.js` declares `vFogWorldPos` and not `vFogDepth`.
 */
export const AP_K = 6.0e-4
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
