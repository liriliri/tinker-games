import { defineShader, glslAndTsl } from '../defineShader'
import vertexShader from './trackProbeBlend.vert?raw'
import fragmentShader from './trackProbeBlend.frag?raw'
import shaders from './shaders'

export const trackProbeBlend = defineShader({
  ...shaders.trackProbeBlend,
  previewRenderers: glslAndTsl,
  vertexShader,
  fragmentShader,
})

export default shaders.trackProbeBlend
