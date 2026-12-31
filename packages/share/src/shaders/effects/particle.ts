import { composeShader } from '../../lib/shaders/composeShader'
import { defineShader, glslAndTsl } from '../defineShader'
import { lumaGLSL } from '../postprocessing/chunks'
import particleVert from './particle.vert?raw'
import particleFrag from './particle.frag?raw'
import shaders from './shaders'

export const particle = defineShader({
  ...shaders.particle,
  previewRenderers: glslAndTsl,
  vertexShader: particleVert,
  fragmentShader: composeShader(particleFrag, { LUMA_GLSL: lumaGLSL }),
})

export default shaders.particle
