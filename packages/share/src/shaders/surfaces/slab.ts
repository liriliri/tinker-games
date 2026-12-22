import { defineShader } from '../defineShader'
import shaders from './shaders'
import type * as THREE from 'three'
import { chainCompile } from '../../lib/shaders/chainCompile'

function apply(material: THREE.MeshStandardMaterial) {
  chainCompile(material, 'slab-panel-variety-v1', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `
      // Per-panel random rotate / flip so neighbouring tiles differ.
      vec2 tid = floor(vMapUv);
      float hs = fract(sin(dot(tid, vec2(12.9898, 78.233))) * 43758.5453);
      float rk = floor(hs * 4.0);
      float fl = fract(hs * 7.13) > 0.5 ? -1.0 : 1.0;
      float ca = cos(rk * 1.5707963);
      float sa = sin(rk * 1.5707963);
      mat2 RT = mat2(ca, sa, -sa, ca);
      vec2 fq = RT * (fract(vMapUv) - 0.5);
      fq.x *= fl;
      vec2 gT = tid + fq + 0.5;
      vec2 gdx = RT * dFdx(vMapUv);
      gdx.x *= fl;
      vec2 gdy = RT * dFdy(vMapUv);
      gdy.x *= fl;
      vec4 sampledDiffuseColor = textureGrad(map, gT, gdx, gdy);
      diffuseColor *= sampledDiffuseColor;
      // Soft cool / warm panel tint.
      vec3 cool = vec3(0.97, 0.98, 1.0);
      vec3 warm = vec3(1.06, 1.03, 0.98);
      diffuseColor.rgb *= mix(cool, warm, fract(hs * 3.71));
      diffuseColor.rgb *= 0.96 + 0.12 * fract(hs * 5.91);
      `,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
      float roughnessFactor = roughness;
      #ifdef USE_ROUGHNESSMAP
        vec4 texelRoughness = textureGrad(roughnessMap, gT, gdx, gdy);
        roughnessFactor = roughness * texelRoughness.g;
      #endif
      `,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `
      #ifdef USE_NORMALMAP_OBJECTSPACE
        normal = textureGrad(normalMap, gT, gdx, gdy).xyz * 2.0 - 1.0;
        #ifdef FLIP_SIDED
          normal = -normal;
        #endif
        #ifdef DOUBLE_SIDED
          normal = normal * faceDirection;
        #endif
        normal = normalize(normalMatrix * normal);
      #elif defined( USE_NORMALMAP_TANGENTSPACE )
        vec3 mapN = textureGrad(normalMap, gT, gdx, gdy).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale;
        normal = normalize(tbn * mapN);
      #elif defined( USE_BUMPMAP )
        normal = perturbNormalArb( -vViewPosition, normal, dHdxy_fwd(), faceDirection );
      #endif
      `,
    )
  })
}

export const slab = defineShader({ ...shaders.slab, apply })

export default shaders.slab
