import { defineShader } from '../defineShader'
import vertexShader from './trackProbeBlend.vert?raw'
import fragmentShader from './trackProbeBlend.frag?raw'
import shaders from './shaders'

export const trackProbeBlend = defineShader({
  ...shaders.trackProbeBlend,
  vertexShader,
  fragmentShader,
})

export default shaders.trackProbeBlend
