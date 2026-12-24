import { defineShader } from '../defineShader'
import shaders from './shaders'
import vertexShader from './explosion.vert?raw'
import fragmentShader from './explosion.frag?raw'

export const explosion = defineShader({
  ...shaders.explosion,
  vertexShader,
  fragmentShader,
})

export default shaders.explosion
