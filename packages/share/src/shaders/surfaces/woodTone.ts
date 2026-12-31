import { defineShader, glslAndTsl } from '../defineShader'
import shaders from './shaders'
import { chainCompile } from '../../lib/shaders/chainCompile'
import * as THREE from 'three'

export interface WoodToneOptions {
  /** How much of the flat luminance stays in the albedo. */
  saturation?: number
  /** Colour balance applied after the desaturation. */
  balance?: [number, number, number]
  key?: string
}

/**
 * Wood tone — keeps the plank's hue but drops most of its saturation.
 *
 * A photo of real wood carries a strong colour, which reads as painted plastic
 * under a bright board light, so the albedo is pulled part way back to its
 * luminance.
 */
function apply<T extends THREE.Material>(
  material: T,
  options: WoodToneOptions = {},
): T {
  const saturation = options.saturation ?? 0.72
  const balance = options.balance ?? [0.96, 1.0, 1.03]
  const key = `wood-tone-${options.key ?? 'a'}`

  chainCompile(material, key, (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      float woodLuminance = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
      diffuseColor.rgb = mix( vec3( woodLuminance ), diffuseColor.rgb, ${saturation.toFixed(3)} );
      diffuseColor.rgb *= vec3( ${balance[0].toFixed(4)}, ${balance[1].toFixed(4)}, ${balance[2].toFixed(4)} );`,
    )
  })
  return material
}

export const woodTone = defineShader({
  ...shaders.woodTone,
  previewRenderers: glslAndTsl,
  apply,
})

export default shaders.woodTone
