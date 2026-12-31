import type * as THREE from 'three'
import { defineShader, glslAndTsl } from '../defineShader'
import bodyRainGLSL from './bodyRain.glsl?raw'
import shaders from './shaders'

// Keep the car's ground probe and livery shader patches in the same program.
export const bodyRain = defineShader({
  ...shaders.bodyRain,
  previewRenderers: glslAndTsl,
  apply(material: THREE.Material, flow: THREE.Vector3, gloves = false) {
    const compile = material.onBeforeCompile
    const key = material.customProgramCacheKey()
    material.customProgramCacheKey = () =>
      key + (gloves ? '-glove-rain' : '-body-rain')
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer)
      shader.uniforms.uBodyRain = { value: flow }
      shader.vertexShader =
        'varying vec3 vShell;\n' +
        (gloves ? '' : 'varying vec3 vShellNormal;\n') +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvShell = position;' +
            (gloves ? '' : 'vShellNormal = normal;'),
        )
      if (gloves) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
        if (uBodyRain.y >= 0.0) {
          float soak = gloveMoisture();
          diffuseColor.rgb *= mix(0.74, 0.42, soak);
          roughnessFactor = mix(0.7, 0.46, soak);
        }`,
        )
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          'outgoingLight = wetShell(outgoingLight, vViewPosition, normal);\n#include <opaque_fragment>',
        )
      } else {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <clearcoat_normal_fragment_maps>',
          `#include <clearcoat_normal_fragment_maps>
        float waterRim = 0.0;
        if (uBodyRain.y >= 0.0) {
          vec2 water = bodyWater();
          vec3 slope = waterGradient(-vViewPosition, nonPerturbedNormal, water.y);
          vec3 eye = normalize(vViewPosition);
          vec3 beadNormal = normalize(nonPerturbedNormal - slope);
          float rim = 1.0 - clamp(dot(beadNormal, eye), 0.0, 1.0);
          float sky = dot(reflect(-eye, beadNormal), viewMatrix[1].xyz);
          waterRim = smoothstep(-0.22, 0.55, sky) * (0.1 + 0.9 * rim * rim)
            * min(1.0, 3.5 * length(slope)) * smoothstep(0.0, 0.34, water.x);
          normal = normalize(normal - 0.65 * slope);
          roughnessFactor = mix(roughnessFactor, 0.115, water.x);
          diffuseColor.rgb *= 1.0 - 0.12 * water.x;
          #ifdef USE_CLEARCOAT
            clearcoatNormal = normalize(clearcoatNormal - slope);
          #endif
        }`,
        )
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `outgoingLight = mix(outgoingLight, vec3(0.31, 0.38, 0.46), waterRim * 0.62);
        #include <opaque_fragment>`,
        )
      }
      shader.fragmentShader =
        (gloves ? '#define WET_GLOVES\n' : '') +
        bodyRainGLSL +
        '\n' +
        shader.fragmentShader
    }
    material.needsUpdate = true
  },
})

export default shaders.bodyRain
