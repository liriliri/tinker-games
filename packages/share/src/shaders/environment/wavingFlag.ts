import { defineShader, glslAndTsl } from '../defineShader'
import shaders from './shaders'
import vertexShader from './wavingFlag.vert?raw'
import fragmentShader from './wavingFlag.frag?raw'

/**
 * FLAGS ARE SHADED CLOTH, NOT A FLAT FILL. The ripple already displaces the
 * surface, so its analytic derivative gives a real normal for free: `dz/dw`
 * against the flag's own width, keyed in VIEW space (the environment has no
 * handle on the sun, and a world-space key is wrong at several times of day).
 */
export const wavingFlag = defineShader({
  ...shaders.wavingFlag,
  previewRenderers: glslAndTsl,
  vertexShader,
  fragmentShader,
})
export default shaders.wavingFlag
