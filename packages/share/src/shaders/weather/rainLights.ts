import { defineShader } from '../defineShader'
import rainLightsVert from './rainLights.vert?raw'
import rainLightsFrag from './rainLights.frag?raw'
import shaders from './shaders'

export const rainLights = defineShader({
  ...shaders.rainLights,
  vertexShader: rainLightsVert,
  fragmentShader: rainLightsFrag,
})

export default shaders.rainLights
