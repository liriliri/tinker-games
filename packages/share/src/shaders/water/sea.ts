import { defineShader } from '../defineShader'
import vertexShader from './sea.vert?raw'
import fragmentShader from './sea.frag?raw'
import shaders from './shaders'

export const sea = defineShader({
  ...shaders.sea,
  vertexShader,
  fragmentShader,
})

export default shaders.sea
