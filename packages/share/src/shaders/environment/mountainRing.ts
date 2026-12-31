import { defineShader, glslAndTsl } from '../defineShader'
import shaders from './shaders'
import vertexShader from './mountainRing.vert?raw'
import fragmentShader from './mountainRing.frag?raw'

export const mountainRing = defineShader({
  ...shaders.mountainRing,
  previewRenderers: glslAndTsl,
  vertexShader,
  fragmentShader,
})

export default shaders.mountainRing
