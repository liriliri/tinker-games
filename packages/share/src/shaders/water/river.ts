import { composeShader } from '../composeShader'
import { defineShader } from '../defineShader'
import waterNoiseGLSL from './share/waveNoise.glsl?raw'
import vertexTemplate from './river.vert?raw'
import fragmentTemplate from './river.frag?raw'
import shaders from './shaders'

const chunks = { WATER_NOISE_GLSL: waterNoiseGLSL }

export const river = defineShader({
  ...shaders.river,
  vertexShader: composeShader(vertexTemplate, chunks),
  fragmentShader: composeShader(fragmentTemplate, chunks),
})

export default shaders.river
