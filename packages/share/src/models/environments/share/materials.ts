import type * as THREE from 'three'

/** Tint vertex colours from an instanced RGB attribute on masked vertices. */
export function applyInstanceMaskTint(
  material: THREE.MeshStandardMaterial,
  attribute: string,
  cacheKey: string,
): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec3 ${attribute};\nattribute float aMask;`,
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>\nvColor.xyz *= mix( vec3( 1.0 ), ${attribute}, aMask );`,
      )
  }
  material.customProgramCacheKey = () => cacheKey
  return material
}
