import * as THREE from 'three'
import bodyRain from '../shaders/rain/bodyRain.glsl?raw'

// Keep the car's ground probe and livery shader patches in the same program.
export function addBodyRain(
  material: THREE.Material,
  flow: THREE.Vector3,
  gloves = false,
) {
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () =>
    key + (gloves ? '-glove-rain' : '-body-rain')
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.uniforms.uBodyRain = { value: flow }
    shader.vertexShader =
      'varying vec3 vShell;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvShell = position;',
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
    }
    shader.fragmentShader =
      (gloves ? '#define WET_GLOVES\n' : '') +
      bodyRain +
      '\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight = wetShell(outgoingLight, vViewPosition, normal);\n#include <opaque_fragment>',
      )
  }
  material.needsUpdate = true
}
