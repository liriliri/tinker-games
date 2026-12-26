import { defineShader } from '../defineShader'
import shaders from './shaders'
import vertexShader from './mountainRing.vert?raw'
import fragmentShader from './mountainRing.frag?raw'

export const mountainRing = defineShader({
  ...shaders.mountainRing,
  vertexShader,
  fragmentShader,
})

export default shaders.mountainRing
