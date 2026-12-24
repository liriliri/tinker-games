import { defineShader } from '../defineShader'
import shaders from './shaders'
import vertexShader from './sky.vert?raw'
import fragmentShader from './sky.frag?raw'

export const sky = defineShader({
  ...shaders.sky,
  vertexShader,
  fragmentShader,
})

export default shaders.sky
