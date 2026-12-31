import { defineShader } from '../defineShader'
import smokeRibbonVert from './smokeRibbon.vert?raw'
import smokeRibbonFrag from './smokeRibbon.frag?raw'
import shaders from './shaders'

export const smokeRibbon = defineShader({
  ...shaders.smokeRibbon,
  vertexShader: smokeRibbonVert,
  fragmentShader: smokeRibbonFrag,
})

export default shaders.smokeRibbon
