/** Particle shader sources for smoke, dust, sparks and debris. */
import { composeShader } from 'tinker-share/shaders/composeShader'
import particleVert from './particle.vert?raw'
import particleFrag from './particle.frag?raw'
import { lumaGLSL } from 'tinker-share/shaders/postprocessing/chunks'

export const VERT = particleVert
export const FRAG = composeShader(particleFrag, { LUMA_GLSL: lumaGLSL })
