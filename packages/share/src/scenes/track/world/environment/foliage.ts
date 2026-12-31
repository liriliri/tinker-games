import * as THREE from 'three'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import type { AerialPerspectiveOptions } from './common'
// Scale the extra woodland haze down with scene extinction in clear weather.
const AP_K = 6.0e-4
export function aerialPerspective<T extends THREE.Material>(
  mat: T,
  { k = AP_K, max = 0.46, desat = 0.42, key }: AerialPerspectiveOptions,
): T {
  if (key === 'tree-leaves' || key === 'woodland-card')
    mat.userData.matteFoliage = true
  chainCompile(mat, `apex-ap-${key}`, (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `
#include <fog_fragment>
#if defined( USE_FOG ) && defined( FOG_EXP2 )
  {
    vec3 apRay = vFogWorldPos - cameraPosition;
    float apD = max( length( apRay ), 1e-4 );
    float apT = apD * min( fogDensity / 0.00038, 1.0 ) * ${k.toExponential(4)};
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
  })
  return mat
}
