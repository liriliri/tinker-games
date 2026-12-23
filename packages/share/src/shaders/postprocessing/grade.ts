import { defineShader } from '../defineShader'
import shaders from './shaders'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import vertexShader from './grade.vert?raw'
import fragmentShader from './grade.frag?raw'

/**
 * Saltline-inspired grade: teal shadows, warm highlights, soft S-curve,
 * lifted blacks, and a light vignette. Applied in linear space; tone mapping
 * and output encoding run in the same pass.
 */
const SaltlineGradeShader = {
  name: 'SaltlineGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.28 },
  },
  vertexShader,
  fragmentShader,
}

function create() {
  return new ShaderPass(SaltlineGradeShader)
}

export const grade = defineShader({ ...shaders.grade, create })

export default shaders.grade
