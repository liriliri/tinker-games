import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
import taaGLSL from './taa.glsl?raw'

// Embed ApplyFXAA(texture, inverseSize, uv) in an existing final colour pass.
const fxaa = FXAAShader.fragmentShader
export const fxaaGLSL = fxaa.slice(
  fxaa.indexOf('#define EDGE_STEP_COUNT'),
  fxaa.indexOf('void main()'),
)

// resolveTAA needs tCurrent, uTexel, rawDepth() and luma() from the host shader.
export { taaGLSL }
