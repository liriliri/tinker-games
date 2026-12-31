import * as THREE from 'three'
import { chainCompile } from '../../../lib/shaders/chainCompile'
import barkGLSL from './bark.glsl?raw'

const profiles = {
  oak: { shadow: 0x30251f, plate: 0x645340, relief: 0.005 },
  pine: { shadow: 0x342922, plate: 0x765a43, relief: 0.006 },
  aspen: { shadow: 0x473d32, plate: 0xa49a80, relief: 0.0018 },
}

export type BarkKind = keyof typeof profiles

export function createBarkMaterial(kind: BarkKind) {
  const { shadow, plate, relief } = profiles[kind]
  const material = new THREE.MeshStandardMaterial({ roughness: 0.96 })
  // Match barkSurface's filtered average when the renderer uses node materials.
  material.userData.barkAlbedo = new THREE.Color(shadow)
    .lerp(new THREE.Color(plate), 0.52)
    .getHex()
  chainCompile(material, `tree-bark-${kind}`, (shader) => {
    shader.uniforms.uBarkShadow = { value: new THREE.Color(shadow) }
    shader.uniforms.uBarkPlate = { value: new THREE.Color(plate) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBarkUv;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvBarkUv = uv;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
#define BARK_${kind.toUpperCase()}
uniform vec3 uBarkShadow;
uniform vec3 uBarkPlate;
${barkGLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 bark = barkSurface(vBarkUv);
diffuseColor.rgb *= mix(uBarkShadow, uBarkPlate, clamp(bark.x, 0.0, 1.0));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `normal = barkNormal(normal, -vViewPosition, bark.y * ${relief.toFixed(4)});`,
      )
  })
  return material
}
