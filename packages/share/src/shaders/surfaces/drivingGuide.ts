import type * as THREE from 'three'
import { defineShader, glslAndTsl } from '../defineShader'
import shaders from './shaders'

export const drivingGuide = defineShader({
  ...shaders.drivingGuide,
  previewRenderers: glslAndTsl,
  apply(material: THREE.Material) {
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec2 vGuideUv;',
        )
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvGuideUv = uv;')
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec2 vGuideUv;',
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float chevron = vGuideUv.y + abs(vGuideUv.x - 0.5) * 0.65;
          float aa = clamp(fwidth(chevron), 0.001, 0.22);
          float band = abs(fract(chevron) - 0.5);
          diffuseColor.a *= 1.0 - smoothstep(0.11 - aa, 0.11 + aa, band);`,
        )
    }
    material.customProgramCacheKey = () => 'driving-guide-chevrons'
    material.needsUpdate = true
  },
})

export default shaders.drivingGuide
