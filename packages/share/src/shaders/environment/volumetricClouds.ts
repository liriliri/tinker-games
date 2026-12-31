import { defineShader, glslAndTsl } from '../defineShader'
import { atmosphericSkyFragment } from './atmosphericSky'
import vertexShader from './volumetricClouds.vert?raw'
import shaders from './shaders'

export const volumetricClouds = defineShader({
  ...shaders.volumetricClouds,
  previewRenderers: glslAndTsl,
  vertexShader,
  fragmentShader: atmosphericSkyFragment.replace(
    /}\s*$/,
    '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  ),
})

export default shaders.volumetricClouds
