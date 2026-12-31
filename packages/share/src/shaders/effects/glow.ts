import { defineShader, glslAndTsl } from '../defineShader'
import glowVert from './glow.vert?raw'
import glowFrag from './glow.frag?raw'
import shaders from './shaders'

export const glow = defineShader({
  ...shaders.glow,
  previewRenderers: glslAndTsl,
  vertexShader: glowVert,
  fragmentShader: glowFrag,
})

export default shaders.glow
