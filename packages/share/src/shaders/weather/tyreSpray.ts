import { defineShader, glslAndTsl } from '../defineShader'
import roadPuddles from '../../scenes/track/shaders/roadPuddles.glsl?raw'
import tyreSprayVert from './tyreSpray.vert?raw'
import tyreSprayFrag from './tyreSpray.frag?raw'
import shaders from './shaders'

export const tyreSpray = defineShader({
  ...shaders.tyreSpray,
  previewRenderers: glslAndTsl,
  vertexShader: roadPuddles + tyreSprayVert,
  fragmentShader: tyreSprayFrag,
})

export default shaders.tyreSpray
