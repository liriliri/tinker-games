import { defineShader } from '../defineShader'
import shaders from './shaders'
import vertexShader from './grassTuft.vert?raw'
import fragmentShader from './grassTuft.frag?raw'

/**
 * Instanced grass cards. The card SHRINKS with view distance instead of fading:
 * an alpha ramp on a discard-based material either pops or needs sorting.
 * `uFade = (start, end)` in metres.
 */
export const grassTuft = defineShader({
  ...shaders.grassTuft,
  vertexShader,
  fragmentShader,
})
export default shaders.grassTuft
