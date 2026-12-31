import { defineShader, glslAndTsl } from '../defineShader'
import shaders from './shaders'
import { chainCompile } from '../../lib/shaders/chainCompile'
import * as THREE from 'three'
function apply<T extends THREE.Material>(
  mat: T,
  macro = 0.173,
  low = 0.041,
  strength = 0.45,
): T {
  mat.userData.breakTilingOptions = [macro, low, strength]
  chainCompile(mat, `env-tilebreak-${macro}-${low}-${strength}`, (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      {
        vec3 macroC = texture2D( map, vMapUv * ${macro.toFixed(4)} ).rgb;
        float lowV = texture2D( map, vMapUv * ${low.toFixed(4)} ).g;
        diffuseColor.rgb = mix( diffuseColor.rgb, macroC, ${strength.toFixed(3)} );
        diffuseColor.rgb *= 0.80 + 0.44 * lowV;
      }`,
    )
  })
  return mat
}

export const breakTiling = defineShader({
  ...shaders.breakTiling,
  previewRenderers: glslAndTsl,
  apply,
})
export default shaders.breakTiling
