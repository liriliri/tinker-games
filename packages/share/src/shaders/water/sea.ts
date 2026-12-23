import { composeShader } from '../composeShader'
import { defineShader } from '../defineShader'
import waterNoiseGLSL from './share/waveNoise.glsl?raw'
import waveTemplate from './share/wave.glsl?raw'
import vertexTemplate from './sea.vert?raw'
import fragmentTemplate from './sea.frag?raw'
import shaders from './shaders'

const WAVE_GLSL = composeShader(waveTemplate, {
  WATER_NOISE_GLSL: waterNoiseGLSL,
})

export const sea = defineShader({
  ...shaders.sea,
  vertexShader: composeShader(vertexTemplate, { WAVE_GLSL }),
  fragmentShader: composeShader(fragmentTemplate, { WAVE_GLSL }),
})

export default shaders.sea
