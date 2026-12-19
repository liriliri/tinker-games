/**
 * Shader patching for the wheel materials.
 *
 * Add a shader patch to a material WITHOUT throwing away the one it arrived
 * with. This is the reason the aero cover had no environment response at all.
 *
 * `materials.js` gives every car material a patched `onBeforeCompile` that
 * installs the per-material env gain and the grounded probe, and its `clone()`
 * is overridden to re-install it. Every wheel material factory then did
 *
 *     const m = this.materials.paintSecondary.clone();
 *     m.onBeforeCompile = (shader) => { ...my patch... };
 *
 * which is a plain assignment over that own property. The cover, the disc, the
 * duct and the links therefore compiled with the STOCK envmap chunk: no gain
 * uniform, no horizon, and - because three overwrites `envMapIntensity` with
 * `scene.environmentIntensity` whenever a material has no `envMap` of its own
 * - the measured `m.envMapIntensity = 0.38` on the cover was silently
 * replaced with 1.0 before every draw.
 *
 * Compose instead. Cache keys compose too, or two materials that differ only
 * in their own patch would share a program.
 */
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
