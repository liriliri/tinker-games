import { defineShader, glslAndTsl } from '../defineShader'
import bodySplashesVert from './bodySplashes.vert?raw'
import bodySplashesFrag from './bodySplashes.frag?raw'
import shaders from './shaders'

export const bodySplashes = defineShader({
  ...shaders.bodySplashes,
  previewRenderers: glslAndTsl,
  vertexShader: bodySplashesVert,
  fragmentShader: bodySplashesFrag,
})

export default shaders.bodySplashes
