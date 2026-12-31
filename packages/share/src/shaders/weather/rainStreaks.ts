import { defineShader, glslAndTsl } from '../defineShader'
import rainStreaksVert from './rainStreaks.vert?raw'
import rainStreaksFrag from './rainStreaks.frag?raw'
import shaders from './shaders'

export const rainStreaks = defineShader({
  ...shaders.rainStreaks,
  previewRenderers: glslAndTsl,
  vertexShader: rainStreaksVert,
  fragmentShader: rainStreaksFrag,
})

export default shaders.rainStreaks
