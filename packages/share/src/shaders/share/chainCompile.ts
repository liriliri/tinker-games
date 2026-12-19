/** Compose material patches and their program cache keys in order. */
import type * as THREE from 'three'

export function chainCompile(
  m: THREE.Material,
  key: string,
  extra: (
    shader: THREE.WebGLProgramParametersWithUniforms,
    renderer: THREE.WebGLRenderer,
  ) => void,
): THREE.Material {
  const prev = Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')
    ? m.onBeforeCompile
    : null
  const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey() : ''
  m.onBeforeCompile = function chained(
    this: THREE.Material,
    shader: THREE.WebGLProgramParametersWithUniforms,
    renderer: THREE.WebGLRenderer,
  ) {
    if (prev) prev.call(this, shader, renderer)
    extra.call(this, shader, renderer)
  }
  m.customProgramCacheKey = () => `${prevKey}|${key}`
  return m
}
